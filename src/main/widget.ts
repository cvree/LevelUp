import { readdirSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { WidgetState } from '../shared/ipc'
import { WIDGET_PAGE } from './widget-page'

/**
 * The stream widget: a page for a Streamlabs Desktop or OBS browser source, served only on this PC
 * (127.0.0.1). It sends nothing anywhere: OBS asks for it. Off until the user switches it on.
 * Only text (phase, counts, level, streak, fighter sizes) ever goes through it, never video.
 */
export interface WidgetStatus { running: boolean; url: string | null; error: string | null }

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src data:; base-uri 'none'; form-action 'none'"

export class WidgetServer {
  private server: Server | null = null
  private port = 0
  private state: WidgetState | null = null
  private clients = new Set<ServerResponse>()
  private fonts = new Map<string, Buffer | null>()
  private lastError: string | null = null

  constructor(private readonly rendererDir: string | null, private readonly onEvent: (type: string, data: Record<string, unknown>) => void = () => {}) {}

  status(): WidgetStatus {
    return { running: this.server !== null, url: this.server ? `http://127.0.0.1:${this.port}/widget` : null, error: this.lastError }
  }

  /** Starts on 127.0.0.1:port (0 picks a free port, for tests). Resolves with the status either way. */
  async start(port: number): Promise<WidgetStatus> {
    if (this.server && (port === 0 || port === this.port)) return this.status()
    await this.stop()
    const server = createServer((req, res) => this.handle(req, res))
    this.lastError = null
    await new Promise<void>((resolve) => {
      server.once('error', (e: NodeJS.ErrnoException) => {
        this.lastError = e.code === 'EADDRINUSE' ? `Port ${port} is busy. Pick another port.` : e.message
        this.onEvent('widget.error', { code: e.code ?? null })
        resolve()
      })
      server.listen(port, '127.0.0.1', () => {
        this.server = server
        const addr = server.address()
        this.port = typeof addr === 'object' && addr ? addr.port : port
        this.onEvent('widget.started', { port: this.port })
        resolve()
      })
    })
    return this.status()
  }

  async stop(): Promise<void> {
    for (const c of this.clients) c.end()
    this.clients.clear()
    const s = this.server
    this.server = null
    if (s) await new Promise<void>((resolve) => s.close(() => resolve()))
  }

  push(state: WidgetState): void {
    this.state = state
    const msg = `data: ${JSON.stringify(state)}\n\n`
    for (const c of this.clients) c.write(msg)
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    // Only this PC, and only under its own name: blocks DNS-rebinding pages from reading the widget.
    const host = (req.headers.host ?? '').toLowerCase()
    if (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`) return end(res, 403, 'Forbidden')
    if (req.method !== 'GET') return end(res, 405, 'Method not allowed')
    const path = (req.url ?? '/').split('?')[0]
    const common = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }
    if (path === '/' || path === '/widget') {
      res.writeHead(200, { ...common, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP })
      return void res.end(WIDGET_PAGE)
    }
    if (path === '/state') {
      res.writeHead(200, { ...common, 'Content-Type': 'application/json' })
      return void res.end(JSON.stringify(this.state))
    }
    if (path === '/events') {
      res.writeHead(200, { ...common, 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
      res.write('retry: 1000\n\n')
      if (this.state) res.write(`data: ${JSON.stringify(this.state)}\n\n`)
      this.clients.add(res)
      req.on('close', () => this.clients.delete(res))
      return
    }
    if (path === '/font.woff2' || path === '/street.woff2') {
      const font = this.loadFont(path === '/font.woff2' ? DISPLAY_FONT : /^sedgwick-ave-display-latin-400-normal.*\.woff2$/)
      if (!font) return end(res, 404, 'Not found')
      res.writeHead(200, { ...common, 'Content-Type': 'font/woff2' })
      return void res.end(font)
    }
    end(res, 404, 'Not found')
  }

  /**
   * The app's own bundled fonts (Chakra Petch for the HUD, Sedgwick Ave Display for Street alerts), so the widget
   * matches the app without loading anything remote.
   */
  private loadFont(pattern: RegExp): Buffer | null {
    const key = pattern.source
    if (!this.fonts.has(key)) this.fonts.set(key, findBundledFont(this.rendererDir, pattern))
    return this.fonts.get(key) ?? null
  }
}

/** One of the renderer's bundled fonts, or null (pages then fall back to system fonts). Shared with the phone view. */
export function findBundledFont(rendererDir: string | null, pattern: RegExp): Buffer | null {
  if (!rendererDir) return null
  try {
    const dir = join(rendererDir, 'assets')
    const file = readdirSync(dir).find((f) => pattern.test(f))
    return file ? readFileSync(join(dir, file)) : null
  } catch {
    return null
  }
}

export const DISPLAY_FONT = /^chakra-petch-latin-700-normal.*\.woff2$/

function end(res: ServerResponse, code: number, text: string): void {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
  res.end(text)
}
