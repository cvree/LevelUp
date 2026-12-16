import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TwitchAuth } from './twitch'
import type { KeyProtector } from './flex'

const xor = (b: Buffer): Buffer => Buffer.from(b.map((x) => x ^ 0x33))
const protector: KeyProtector = { available: () => true, protect: xor, unprotect: xor }

let server: Server | null = null
afterEach(() => { server?.close(); server = null })

/** A tiny fake of id.twitch.tv: the user "approves" after `pendingPolls` polls. */
async function fakeTwitch(pendingPolls = 1): Promise<{ base: string; calls: string[] }> {
  const calls: string[] = []
  let polls = 0
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      calls.push(`${req.method} ${req.url} ${body}`)
      const json = (code: number, v: unknown): void => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)) }
      if (req.url === '/oauth2/device') return json(200, { device_code: 'dev1', user_code: 'ABCD-EFGH', verification_uri: 'https://www.twitch.tv/activate', expires_in: 1800, interval: 1 })
      if (req.url === '/oauth2/token' && body.includes('device_code')) {
        if (polls++ < pendingPolls) return json(400, { status: 400, message: 'authorization_pending' })
        return json(200, { access_token: 'acc1', refresh_token: 'ref1', expires_in: 14000 })
      }
      if (req.url === '/oauth2/validate') return req.headers.authorization === 'OAuth acc1' ? json(200, { login: 'cvstreams', user_id: '42' }) : json(401, {})
      if (req.url === '/oauth2/revoke') return json(200, {})
      json(404, {})
    })
  })
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()))
  const port = (server!.address() as { port: number }).port
  return { base: `http://127.0.0.1:${port}`, calls }
}

const until = async (fn: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)) }
}

describe('Twitch device code sign-in', () => {
  it('does nothing without a client id', async () => {
    const t = new TwitchAuth('', mkdtempSync(join(tmpdir(), 'tw-')), protector)
    expect(t.getStatus()).toEqual({ state: 'not_configured' })
    expect(await t.signIn()).toEqual({ state: 'not_configured' })
  })

  it('shows a code, polls until approved, and stores the token encrypted', async () => {
    const { base, calls } = await fakeTwitch(1)
    const dir = mkdtempSync(join(tmpdir(), 'tw-'))
    const t = new TwitchAuth('client1', dir, protector, base)
    expect(t.getStatus()).toEqual({ state: 'signed_out' })
    const waiting = await t.signIn()
    expect(waiting).toMatchObject({ state: 'waiting', userCode: 'ABCD-EFGH', verificationUri: 'https://www.twitch.tv/activate' })
    await until(() => t.getStatus().state === 'signed_in')
    expect(t.getStatus()).toEqual({ state: 'signed_in', login: 'cvstreams' })
    expect(calls[0]).toContain('scopes=channel%3Aread%3Aredemptions+user%3Aread%3Achat')
    const raw = readFileSync(join(dir, 'twitch-token.bin'))
    expect(raw.toString('utf8')).not.toContain('acc1')
    // A restart finds the session again.
    expect(new TwitchAuth('client1', dir, protector, base).getStatus()).toEqual({ state: 'signed_in', login: 'cvstreams' })
    expect(await t.accessToken()).toBe('acc1')
    t.dispose()
  })

  it('signs out by revoking and deleting the token', async () => {
    const { base, calls } = await fakeTwitch(0)
    const dir = mkdtempSync(join(tmpdir(), 'tw-'))
    const t = new TwitchAuth('client1', dir, protector, base)
    await t.signIn()
    await until(() => t.getStatus().state === 'signed_in')
    expect(await t.signOut()).toEqual({ state: 'signed_out' })
    expect(existsSync(join(dir, 'twitch-token.bin'))).toBe(false)
    expect(calls.some((c) => c.startsWith('POST /oauth2/revoke') && c.includes('token=acc1'))).toBe(true)
  })

  it('refuses to sign in when the token cannot be protected', async () => {
    const t = new TwitchAuth('client1', mkdtempSync(join(tmpdir(), 'tw-')), { ...protector, available: () => false })
    expect((await t.signIn()).state).toBe('error')
  })
})
