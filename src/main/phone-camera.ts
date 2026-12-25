import { createServer, type Server } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { z } from 'zod'
import type { PhoneStatus } from '../shared/ipc'
import { loadOrMakeCert } from './phone-cert'
import { PHONE_CAMERA_PAGE } from './phone-camera-page'
import { end, isLocalNetworkAddress, lanAddresses, qrMatrix } from './phone'

/**
 * Phone camera: a page the phone opens from a QR code, on the same Wi-Fi, with no app. It asks for the phone's
 * camera and streams it straight to LevelUp with WebRTC, phone to PC, inside the home network.
 *
 * This server only carries the handshake (a few kilobytes of text: the offer from the phone and LevelUp's answer).
 * The video itself goes peer to peer and is never seen here and never leaves the network (highlight videos, when on, are filmed in the renderer):
 * no STUN or TURN servers are configured on either side, so only home-network addresses are tried.
 *
 * HTTPS because phone browsers only allow the camera on a secure page; the certificate is LevelUp's own (phone-cert.ts).
 * Off until the user asks for it. Same rules as the phone view: private addresses only, secret pairing path.
 */

const OfferSchema = z.object({ sdp: z.string().min(10).max(20_000) })
const MAX_BODY = 32_000
const ANSWER_TIMEOUT_MS = 15_000
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob: mediastream:; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

export interface PhoneCameraHooks {
  /** Is this the phone camera's current pairing code? */
  keyMatches: (key: string | undefined) => boolean
  /** Counts a wrong path from this address; true once it has tried too many. */
  tooMany: (from: string) => boolean
  pairingKey: () => string
  /** Hands the phone's offer to the app window and resolves with its answer, or null if it couldn't answer. */
  answer: (sdp: string) => Promise<string | null>
  font: () => Buffer | null
  onEvent?: (type: string, data: Record<string, unknown>) => void
  addresses?: () => string[]
}

export class PhoneCameraServer {
  private server: Server | null = null
  private port = 0
  private lastError: string | null = null

  constructor(private readonly dir: string, private readonly hooks: PhoneCameraHooks) {}

  private addresses(): string[] {
    return (this.hooks.addresses ?? lanAddresses)()
  }

  status(): PhoneStatus {
    const ip = this.addresses()[0] ?? null
    const url = this.server && ip ? `https://${ip}:${this.port}/p/${this.hooks.pairingKey()}/` : null
    const error = this.lastError ?? (this.server && !ip ? "This PC isn't on a Wi-Fi or wired network right now." : null)
    return { running: this.server !== null, url, qr: url ? qrMatrix(url) : null, error }
  }

  get running(): boolean {
    return this.server !== null
  }

  async start(port: number, host = '0.0.0.0'): Promise<PhoneStatus> {
    if (this.server && (port === 0 || port === this.port)) return this.status()
    await this.stop()
    this.lastError = null
    const { cert, key } = loadOrMakeCert(join(this.dir, 'phone-cert.json'), this.addresses())
    const server = createServer({ cert, key, minVersion: 'TLSv1.2' }, (req, res) => this.handle(req, res))
    // A phone that hasn't accepted the certificate yet drops the connection; that's expected, not an error.
    server.on('tlsClientError', () => undefined)
    await new Promise<void>((resolve) => {
      server.once('error', (e: NodeJS.ErrnoException) => {
        this.lastError = e.code === 'EADDRINUSE' ? `Port ${port} is busy. Pick another port.` : e.message
        this.hooks.onEvent?.('phone_camera.error', { code: e.code ?? null })
        resolve()
      })
      server.listen(port, host, () => {
        this.server = server
        const addr = server.address()
        this.port = typeof addr === 'object' && addr ? addr.port : port
        this.hooks.onEvent?.('phone_camera.started', { port: this.port })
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

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const from = req.socket.remoteAddress ?? ''
    if (!isLocalNetworkAddress(from)) return end(res, 403, 'Forbidden')
    const parts = ((req.url ?? '/').split('?')[0] ?? '').split('/')
    if (parts.length !== 4 || parts[1] !== 'p' || !this.hooks.keyMatches(parts[2])) {
      if (this.hooks.tooMany(from)) return end(res, 429, 'Too many tries. Wait a minute.')
      return end(res, 404, 'Not found')
    }
    const file = parts[3] ?? ''
    const common = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }
    if (req.method === 'POST' && file === 'offer') return void this.offer(req, res, common)
    if (req.method !== 'GET') return end(res, 405, 'Method not allowed')
    if (file === '') {
      res.writeHead(200, { ...common, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP, 'Permissions-Policy': 'camera=(self), microphone=(), accelerometer=(self), gyroscope=(self)' })
      return void res.end(PHONE_CAMERA_PAGE)
    }
    if (file === 'font.woff2') {
      const font = this.hooks.font()
      if (!font) return end(res, 404, 'Not found')
      res.writeHead(200, { ...common, 'Content-Type': 'font/woff2', 'Cache-Control': 'max-age=86400' })
      return void res.end(font)
    }
    end(res, 404, 'Not found')
  }

  private async offer(req: IncomingMessage, res: ServerResponse, common: Record<string, string>): Promise<void> {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return end(res, 415, 'Send JSON')
    const chunks: Buffer[] = []
    let size = 0
    try {
      for await (const c of req as AsyncIterable<Buffer>) {
        size += c.length
        if (size > MAX_BODY) return end(res, 413, 'Too large')
        chunks.push(c)
      }
    } catch {
      return end(res, 400, 'Bad request')
    }
    let parsed: z.infer<typeof OfferSchema>
    try {
      parsed = OfferSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } catch {
      return end(res, 400, 'Bad request')
    }
    this.hooks.onEvent?.('phone_camera.offer', {})
    const answer = await Promise.race([
      this.hooks.answer(parsed.sdp),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), ANSWER_TIMEOUT_MS))
    ])
    if (!answer) return end(res, 503, 'LevelUp is not ready for a phone camera. Open LevelUp on your PC.')
    res.writeHead(200, { ...common, 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ sdp: answer }))
  }
}
