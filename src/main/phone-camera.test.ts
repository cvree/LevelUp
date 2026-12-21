import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PhoneCameraServer, type PhoneCameraHooks } from './phone-camera'

const KEY = 'k'.repeat(32)
const OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n'

function call(port: number, path: string, opts: { method?: string; body?: string; type?: string } = {}): Promise<{ status: number; body: string; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', rejectUnauthorized: false, headers: opts.type ? { 'Content-Type': opts.type } : {} }, (res) => {
      let body = ''
      res.on('data', (c: Buffer) => { body += c.toString() })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end(opts.body)
  })
}

let dir = ''
let server: PhoneCameraServer | null = null
let offers: string[] = []
let reply: string | null = 'v=0 answer from the app'
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lu-phonecam-')); offers = []; reply = 'v=0 answer from the app' })
afterEach(async () => { await server?.stop(); server = null; rmSync(dir, { recursive: true, force: true }) })

async function started(extra: Partial<PhoneCameraHooks> = {}): Promise<number> {
  let wrong = 0
  server = new PhoneCameraServer(dir, {
    keyMatches: (k) => k === KEY,
    tooMany: () => ++wrong > 3,
    pairingKey: () => KEY,
    answer: async (sdp) => { offers.push(sdp); return reply },
    font: () => null,
    addresses: () => ['192.168.1.20'],
    ...extra
  })
  const st = await server.start(0, '127.0.0.1')
  expect(st.running).toBe(true)
  return Number(new URL(st.url!).port)
}

describe('phone camera server', () => {
  it('serves the camera page over HTTPS under the pairing code only, and links to it by QR', async () => {
    const port = await started()
    const st = server!.status()
    expect(st.url).toBe(`https://192.168.1.20:${port}/p/${KEY}/`)
    expect(st.qr!.length).toBeGreaterThan(20)
    const page = await call(port, `/p/${KEY}/`)
    expect(page.status).toBe(200)
    expect(page.body).toContain('Start camera')
    expect(page.body).toContain('function luUpright(')
    expect(String(page.headers['content-security-policy'])).toContain("connect-src 'self'")
    expect(String(page.headers['permissions-policy'])).toBe('camera=(self), microphone=(), accelerometer=(self), gyroscope=(self)')
    expect((await call(port, '/')).status).toBe(404)
    expect((await call(port, `/p/${'x'.repeat(32)}/`)).status).toBe(404)
  })

  it('slows down guessing', async () => {
    const port = await started()
    for (let i = 0; i < 3; i++) expect((await call(port, `/p/${'x'.repeat(32)}/`)).status).toBe(404)
    expect((await call(port, `/p/${'x'.repeat(32)}/`)).status).toBe(429)
  })

  it('passes the phone’s offer to the app and returns its answer', async () => {
    const port = await started()
    const res = await call(port, `/p/${KEY}/offer`, { method: 'POST', type: 'application/json', body: JSON.stringify({ sdp: OFFER }) })
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ sdp: 'v=0 answer from the app' })
    expect(offers).toEqual([OFFER])
  })

  it('turns away offers that are not JSON, too big, malformed, or that the app could not answer', async () => {
    const port = await started()
    const path = `/p/${KEY}/offer`
    expect((await call(port, path, { method: 'POST', type: 'text/plain', body: OFFER })).status).toBe(415)
    expect((await call(port, path, { method: 'POST', type: 'application/json', body: JSON.stringify({ sdp: 'x'.repeat(40_000) }) })).status).toBe(413)
    expect((await call(port, path, { method: 'POST', type: 'application/json', body: '{"sdp":1}' })).status).toBe(400)
    expect((await call(port, path, { method: 'PUT', type: 'application/json', body: '{}' })).status).toBe(405)
    reply = null
    expect((await call(port, path, { method: 'POST', type: 'application/json', body: JSON.stringify({ sdp: OFFER }) })).status).toBe(503)
    expect(offers).toEqual([OFFER])
  })

  it('stops listening when switched off', async () => {
    const port = await started()
    await server!.stop()
    await expect(call(port, `/p/${KEY}/`)).rejects.toThrow()
    expect(server!.status()).toMatchObject({ running: false, url: null })
  })
})
