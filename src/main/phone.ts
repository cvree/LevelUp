import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import qrcode from 'qrcode-generator'
import { z } from 'zod'
import type { PhoneStatus, WidgetState } from '../shared/ipc'
import { PHONE_PAGE, phoneManifest } from './phone-page'
import { readJson, writeFileAtomic } from './storage'
import { DISPLAY_FONT, findBundledFont } from './widget'

/**
 * Phone view: a page your iPhone (or any phone) opens on your home Wi-Fi to watch your ready check live.
 * Off until the user switches it on. It listens on the local network, answers only private (LAN) addresses,
 * and only under a secret pairing path that the QR code carries. Only text goes through it, never video.
 * Nothing is sent anywhere: the phone asks, the PC answers.
 */

const KEY_RE = /^[A-Za-z0-9_-]{32}$/
/** `cameraKey` was added inside v1 (older files don't have it). */
const PhoneFileSchema = z.object({ version: z.literal(1), key: z.string().regex(KEY_RE), cameraKey: z.string().regex(KEY_RE).optional() })

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
const MAX_BAD_PER_MINUTE = 20

export function newPairingKey(): string {
  return randomBytes(24).toString('base64url')
}

/** True for addresses on this PC or the home network: 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7, fe80::/10. */
export function isLocalNetworkAddress(addr: string | undefined): boolean {
  if (!addr) return false
  const a = addr.toLowerCase().replace(/^::ffff:/, '')
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(a)
  if (v4) {
    const [x, y] = [Number(v4[1]), Number(v4[2])]
    return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254)
  }
  return a === '::1' || /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a)
}

/** This PC's addresses on the home network, best first (192.168 → 10 → 172.16–31). */
export function lanAddresses(ifaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const rank = (ip: string): number => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2)
  const out: string[] = []
  for (const list of Object.values(ifaces)) {
    for (const i of list ?? []) {
      if (i.family === 'IPv4' && !i.internal && isLocalNetworkAddress(i.address) && !i.address.startsWith('169.254.') && !out.includes(i.address)) out.push(i.address)
    }
  }
  return out.sort((a, b) => rank(a) - rank(b))
}

/** The QR code as rows of dark (true) / light (false) modules, for the renderer to draw as SVG. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)))
}

export class PhoneServer {
  private server: Server | null = null
  private port = 0
  private state: WidgetState | null = null
  private key: string
  /**
   * The phone camera's own code. The phone view is plain HTTP, so somebody else on the Wi-Fi could read its code off
   * the air; that must never be enough to pose as the camera that counts reps.
   */
  private cameraKey: string
  private lastError: string | null = null
  private bad = new Map<string, { n: number; since: number }>()
  private icon: Buffer | null | undefined
  private font: Buffer | null | undefined

  constructor(
    private readonly dir: string,
    private readonly iconPath: string | null,
    private readonly rendererDir: string | null,
    private readonly onEvent: (type: string, data: Record<string, unknown>) => void = () => {},
    private readonly addresses: () => string[] = lanAddresses,
    private readonly now: () => number = Date.now
  ) {
    const file = join(dir, 'phone.json')
    const saved = PhoneFileSchema.safeParse(readJson(file, () => {}))
    this.key = saved.success ? saved.data.key : newPairingKey()
    this.cameraKey = (saved.success && saved.data.cameraKey) || newPairingKey()
    if (!saved.success || !saved.data.cameraKey) this.saveKeys()
  }

  status(): PhoneStatus {
    const ip = this.addresses()[0] ?? null
    const url = this.server && ip ? `http://${ip}:${this.port}/p/${this.key}/` : null
    const error = this.lastError ?? (this.server && !ip ? "This PC isn't on a Wi-Fi or wired network right now." : null)
    return { running: this.server !== null, url, qr: url ? qrMatrix(url) : null, error }
  }

  /** A new pairing code. Phones paired with the old one stop updating until they scan again. */
  newCode(): PhoneStatus {
    this.key = newPairingKey()
    this.cameraKey = newPairingKey()
    this.saveKeys()
    this.onEvent('phone.new_code', {})
    return this.status()
  }

  private saveKeys(): void {
    writeFileAtomic(join(this.dir, 'phone.json'), JSON.stringify({ version: 1, key: this.key, cameraKey: this.cameraKey }, null, 2))
  }

  /** Listens on the local network (0 picks a free port, for tests). Resolves with the status either way. */
  async start(port: number, host = '0.0.0.0'): Promise<PhoneStatus> {
    if (this.server && (port === 0 || port === this.port)) return this.status()
    await this.stop()
    const server = createServer((req, res) => this.handle(req, res))
    this.lastError = null
    await new Promise<void>((resolve) => {
      server.once('error', (e: NodeJS.ErrnoException) => {
        this.lastError = e.code === 'EADDRINUSE' ? `Port ${port} is busy. Pick another port.` : e.message
        this.onEvent('phone.error', { code: e.code ?? null })
        resolve()
      })
      server.listen(port, host, () => {
        this.server = server
        const addr = server.address()
        this.port = typeof addr === 'object' && addr ? addr.port : port
        this.onEvent('phone.started', { port: this.port })
        resolve()
      })
    })
    return this.status()
  }

  async stop(): Promise<void> {
    const s = this.server
    this.server = null
    if (s) {
      s.closeAllConnections()
      await new Promise<void>((resolve) => s.close(() => resolve()))
    }
  }

  get cameraPairingKey(): string {
    return this.cameraKey
  }

  /** The app's display font, for the phone pages. */
  displayFont(): Buffer | null {
    if (this.font === undefined) this.font = findBundledFont(this.rendererDir, DISPLAY_FONT)
    return this.font
  }

  push(state: WidgetState): void {
    this.state = state
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const from = req.socket.remoteAddress ?? ''
    if (!isLocalNetworkAddress(from)) return end(res, 403, 'Forbidden')
    if (req.method !== 'GET') return end(res, 405, 'Method not allowed')
    const parts = ((req.url ?? '/').split('?')[0] ?? '').split('/')
    // /p/<key>/<file>
    if (parts.length !== 4 || parts[1] !== 'p' || !this.keyMatches(parts[2])) {
      if (this.tooMany(from)) return end(res, 429, 'Too many tries. Wait a minute.')
      return end(res, 404, 'Not found')
    }
    const file = parts[3] ?? ''
    const common = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }
    if (file === '') {
      res.writeHead(200, { ...common, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP })
      return void res.end(PHONE_PAGE)
    }
    if (file === 'state') {
      res.writeHead(200, { ...common, 'Content-Type': 'application/json' })
      return void res.end(JSON.stringify(this.state))
    }
    if (file === 'app.webmanifest') {
      res.writeHead(200, { ...common, 'Content-Type': 'application/manifest+json' })
      return void res.end(phoneManifest())
    }
    if (file === 'font.woff2') {
      const font = this.displayFont()
      if (!font) return end(res, 404, 'Not found')
      res.writeHead(200, { ...common, 'Content-Type': 'font/woff2', 'Cache-Control': 'max-age=86400' })
      return void res.end(font)
    }
    if (file === 'icon.png') {
      const icon = this.loadIcon()
      if (!icon) return end(res, 404, 'Not found')
      res.writeHead(200, { ...common, 'Content-Type': 'image/png' })
      return void res.end(icon)
    }
    end(res, 404, 'Not found')
  }

  /** True when this is the phone view's current pairing code. */
  keyMatches(candidate: string | undefined): boolean {
    return sameKey(candidate, this.key)
  }

  /** True when this is the phone camera's current pairing code. */
  cameraKeyMatches(candidate: string | undefined): boolean {
    return sameKey(candidate, this.cameraKey)
  }

  /** Slows down guessing: after 20 wrong paths in a minute, that address gets 429 until the minute is up. */
  tooMany(from: string): boolean {
    const t = this.now()
    const b = this.bad.get(from)
    if (!b || t - b.since > 60_000) {
      this.bad.set(from, { n: 1, since: t })
      return false
    }
    b.n += 1
    return b.n > MAX_BAD_PER_MINUTE
  }

  private loadIcon(): Buffer | null {
    if (this.icon !== undefined) return this.icon
    this.icon = this.iconPath && existsSync(this.iconPath) ? readFileSync(this.iconPath) : null
    return this.icon
  }
}

function sameKey(candidate: string | undefined, key: string): boolean {
  if (!candidate || !KEY_RE.test(candidate)) return false
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(key))
}

export function end(res: ServerResponse, code: number, text: string): void {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
  res.end(text)
}
