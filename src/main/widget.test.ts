import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import type { WidgetState } from '../shared/ipc'
import { WidgetServer } from './widget'

const STATE: WidgetState = {
  phase: 'move', focusRemainingMs: 0, focusTotalMs: 1_500_000, count: 4, target: 10, unit: 'push-ups', exercise: 'Push-ups',
  level: 3, xpIntoLevel: 20, xpForNextLevel: 120, streak: 2, quotaReps: 14, quota: 30, fighter: { legs: 0.1, arms: 0.2, chest: 0.2, core: 0 }, challenge: null, gymRank: null, owed: null, lastSet: null, clean: 0
}

function get(port: number, path: string, opts: { host?: string; method?: string } = {}): Promise<{ status: number; type: string; body: string; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: { host: opts.host ?? `127.0.0.1:${port}` } }, (res) => {
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end()
  })
}

let server: WidgetServer | null = null
afterEach(async () => { await server?.stop(); server = null })

describe('stream widget server', () => {
  it('is off until started, then serves only on 127.0.0.1', async () => {
    server = new WidgetServer(null)
    expect(server.status()).toEqual({ running: false, url: null, error: null })
    const st = await server.start(0)
    expect(st.running).toBe(true)
    expect(st.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/widget$/)
  })

  it('serves the page with a strict CSP and the latest state as JSON', async () => {
    server = new WidgetServer(null)
    const port = Number(new URL((await server.start(0)).url!).port)
    const page = await get(port, '/widget')
    expect(page.status).toBe(200)
    expect(page.type).toContain('text/html')
    expect(String(page.headers['content-security-policy'])).toContain("default-src 'none'")
    expect(page.body).toContain('EventSource')
    expect(JSON.parse((await get(port, '/state')).body)).toBeNull()
    server.push(STATE)
    expect(JSON.parse((await get(port, '/state')).body)).toEqual(STATE)
  })

  it('refuses other host names (DNS rebinding) and anything but GET', async () => {
    server = new WidgetServer(null)
    const port = Number(new URL((await server.start(0)).url!).port)
    expect((await get(port, '/state', { host: 'evil.example:80' })).status).toBe(403)
    expect((await get(port, '/state', { method: 'POST' })).status).toBe(405)
    expect((await get(port, '/state', { host: `localhost:${port}` })).status).toBe(200)
  })

  it('streams updates to connected widgets', async () => {
    server = new WidgetServer(null)
    const port = Number(new URL((await server.start(0)).url!).port)
    const got = new Promise<string>((resolve) => {
      const req = request({ host: '127.0.0.1', port, path: '/events', headers: { host: `127.0.0.1:${port}` } }, (res) => {
        let buf = ''
        res.on('data', (c) => {
          buf += c
          const m = buf.match(/data: (.+)\n\n/)
          if (m) { resolve(m[1]!); req.destroy() }
        })
      })
      req.end()
    })
    await new Promise((r) => setTimeout(r, 50))
    server.push(STATE)
    expect(JSON.parse(await got)).toEqual(STATE)
  })

  it('reports a busy port instead of crashing', async () => {
    const first = new WidgetServer(null)
    const port = Number(new URL((await first.start(0)).url!).port)
    server = new WidgetServer(null)
    const st = await server.start(port)
    expect(st.running).toBe(false)
    expect(st.error).toContain('busy')
    await first.stop()
  })
})

describe('stream widget fonts', () => {
  it('serves the bundled display and Street fonts from the app, nothing remote', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'readyup-widget-'))
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'assets', 'chakra-petch-latin-700-normal-abc.woff2'), 'C')
    writeFileSync(join(dir, 'assets', 'sedgwick-ave-display-latin-400-normal-xyz.woff2'), 'S')
    server = new WidgetServer(dir)
    const st = await server.start(0)
    const port = Number(new URL(st.url!).port)
    expect(await get(port, '/font.woff2')).toMatchObject({ status: 200, type: 'font/woff2', body: 'C' })
    expect(await get(port, '/street.woff2')).toMatchObject({ status: 200, type: 'font/woff2', body: 'S' })
    expect((await get(port, '/widget')).body).toContain('url("/street.woff2")')
  })
})
