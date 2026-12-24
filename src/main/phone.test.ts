import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WidgetState } from '../shared/ipc'
import { PhoneServer, isLocalNetworkAddress, lanAddresses, qrMatrix } from './phone'

const STATE: WidgetState = {
  phase: 'move', focusRemainingMs: 0, focusTotalMs: 1_500_000, count: 4, target: 10, unit: 'push-ups', exercise: 'Push-ups',
  level: 3, xpIntoLevel: 20, xpForNextLevel: 120, streak: 2, quotaReps: 14, quota: 30, fighter: { legs: 0.1, arms: 0.2, chest: 0.2, core: 0 }, challenge: null, gymRank: null, owed: null, lastSet: null, clean: 0
}

function get(port: number, path: string, method = 'GET'): Promise<{ status: number; type: string; body: string; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method }, (res) => {
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end()
  })
}

let dir = ''
let server: PhoneServer | null = null
let clock = 0
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lu-phone-')); clock = 1_000_000 })
afterEach(async () => { await server?.stop(); server = null; rmSync(dir, { recursive: true, force: true }) })

/** Listens on 127.0.0.1 in tests, and pretends the PC's Wi-Fi address is 192.168.1.20. */
async function started(): Promise<{ port: number; path: string }> {
  server = new PhoneServer(dir, null, null, () => {}, () => ['192.168.1.20'], () => clock)
  const st = await server.start(0, '127.0.0.1')
  const url = new URL(st.url!)
  return { port: Number(url.port), path: url.pathname }
}

describe('phone view: who may connect', () => {
  it('accepts this PC and home-network addresses only', () => {
    for (const a of ['127.0.0.1', '192.168.1.5', '10.0.0.8', '172.16.4.1', '172.31.255.1', '::1', '::ffff:192.168.0.9', 'fe80::1', 'fd12:3456::1']) expect(isLocalNetworkAddress(a), a).toBe(true)
    for (const a of ['8.8.8.8', '172.32.0.1', '100.64.0.1', '2001:db8::1', '::ffff:1.2.3.4', '', undefined]) expect(isLocalNetworkAddress(a), String(a)).toBe(false)
  })

  it('picks the home Wi-Fi address first and skips loopback and link-local', () => {
    const ifaces = {
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      vpn: [{ address: '10.8.0.2', family: 'IPv4', internal: false }],
      wifi: [{ address: '192.168.1.20', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
      apipa: [{ address: '169.254.3.3', family: 'IPv4', internal: false }],
      wan: [{ address: '81.2.3.4', family: 'IPv4', internal: false }]
    } as unknown as Parameters<typeof lanAddresses>[0]
    expect(lanAddresses(ifaces)).toEqual(['192.168.1.20', '10.8.0.2'])
  })
})

describe('phone view server', () => {
  it('is off until started, then gives a pairing link and a QR code for it', async () => {
    server = new PhoneServer(dir, null, null, () => {}, () => ['192.168.1.20'])
    expect(server.status()).toEqual({ running: false, url: null, qr: null, error: null })
    const st = await server.start(0, '127.0.0.1')
    expect(st.url).toMatch(/^http:\/\/192\.168\.1\.20:\d+\/p\/[A-Za-z0-9_-]{32}\/$/)
    expect(st.qr?.length).toBeGreaterThanOrEqual(21)
    expect(st.qr?.every((row) => row.length === st.qr!.length)).toBe(true)
  })

  it('serves the page, manifest and live state only under the pairing path', async () => {
    const { port, path } = await started()
    server!.push(STATE)
    const page = await get(port, path)
    expect(page.status).toBe(200)
    expect(page.headers['content-security-policy']).toContain("default-src 'none'")
    expect(page.body).toContain('apple-mobile-web-app-capable')
    const state = await get(port, `${path}state`)
    expect(JSON.parse(state.body)).toEqual(STATE)
    const manifest = JSON.parse((await get(port, `${path}app.webmanifest`)).body)
    expect(manifest).toMatchObject({ start_url: './', display: 'standalone' })
    expect((await get(port, '/')).status).toBe(404)
    expect((await get(port, '/p/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/state')).status).toBe(404)
    expect((await get(port, `${path}state`, 'POST')).status).toBe(405)
  })

  it('slows down guessing after 20 wrong tries a minute, without locking out the paired phone', async () => {
    const { port, path } = await started()
    for (let i = 0; i < 20; i++) expect((await get(port, `/p/wrong${i}/state`)).status).toBe(404)
    expect((await get(port, '/p/wrong/state')).status).toBe(429)
    expect((await get(port, `${path}state`)).status).toBe(200)
    clock += 61_000
    expect((await get(port, '/p/wrong/state')).status).toBe(404)
  })

  it('keeps the pairing code across restarts, and a new code unpairs the old link', async () => {
    const { port, path } = await started()
    const saved = JSON.parse(readFileSync(join(dir, 'phone.json'), 'utf8'))
    expect(path).toBe(`/p/${saved.key}/`)
    const again = new PhoneServer(dir, null, null, () => {}, () => ['192.168.1.20'])
    expect(again['key']).toBe(saved.key)
    const fresh = server!.newCode()
    expect(new URL(fresh.url!).pathname).not.toBe(path)
    expect((await get(port, `${path}state`)).status).toBe(404)
    expect((await get(port, `${new URL(fresh.url!).pathname}state`)).status).toBe(200)
  })

  it('gives the phone camera a code of its own, so the plain-HTTP view link never opens the camera', async () => {
    const { path } = await started()
    const viewKey = path.split('/')[2]
    const cameraKey = server!.cameraPairingKey
    expect(cameraKey).not.toBe(viewKey)
    expect(server!.cameraKeyMatches(viewKey)).toBe(false)
    expect(server!.keyMatches(cameraKey)).toBe(false)
    expect(server!.cameraKeyMatches(cameraKey)).toBe(true)
    server!.newCode()
    expect(server!.cameraKeyMatches(cameraKey)).toBe(false)
  })

  it('an older pairing file keeps its view code and gains a camera code', () => {
    const key = 'a'.repeat(32)
    writeFileSync(join(dir, 'phone.json'), JSON.stringify({ version: 1, key }))
    const s = new PhoneServer(dir, null, null)
    expect(s.keyMatches(key)).toBe(true)
    expect(s.cameraKeyMatches(key)).toBe(false)
    expect(JSON.parse(readFileSync(join(dir, 'phone.json'), 'utf8'))).toMatchObject({ key, cameraKey: s.cameraPairingKey })
  })

  it('says so when the PC has no network address', async () => {
    server = new PhoneServer(dir, null, null, () => {}, () => [])
    const st = await server.start(0, '127.0.0.1')
    expect(st).toMatchObject({ running: true, url: null, qr: null })
    expect(st.error).toMatch(/isn't on a Wi-Fi/)
  })

  it('encodes a QR matrix', () => {
    const m = qrMatrix('http://192.168.1.20:47821/p/abc/')
    expect(m[0]!.slice(0, 7)).toEqual([true, true, true, true, true, true, true])
  })
})
