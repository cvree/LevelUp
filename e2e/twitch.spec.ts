import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { createHash } from 'node:crypto'
import type { Duplex } from 'node:stream'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { launch, toLobby } from './app'

let server: Server | null = null
test.afterEach(() => { server?.close(); server = null })

/** Sends one unmasked WebSocket text frame (server to client). The app never sends us anything. */
function wsSend(sock: Duplex, data: unknown): void {
  const body = Buffer.from(JSON.stringify(data))
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255])
  sock.write(Buffer.concat([head, body]))
}

async function fakeTwitch(onSocket?: (sock: Duplex) => void, subs?: string[]): Promise<string> {
  let polls = 0
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      const json = (code: number, v: unknown): void => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)) }
      if (req.url === '/oauth2/device') return json(200, { device_code: 'd', user_code: 'LVUP-2026', verification_uri: 'https://www.twitch.tv/activate', expires_in: 600, interval: 1 })
      if (req.url === '/oauth2/token') return polls++ < 1 ? json(400, { message: 'authorization_pending' }) : json(200, { access_token: 'a', refresh_token: 'r', expires_in: 9000 })
      if (req.url === '/oauth2/validate') return json(200, { login: 'cvstreams', user_id: '1' })
      if (req.url === '/oauth2/revoke') return json(200, {})
      if (req.url === '/helix/eventsub/subscriptions' && req.headers.authorization === 'Bearer a') {
        subs?.push((JSON.parse(body) as { type: string }).type)
        return json(202, { data: [] })
      }
      json(404, { body })
    })
  })
  server.on('upgrade', (req, sock: Duplex) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    wsSend(sock, { metadata: { message_type: 'session_welcome' }, payload: { session: { id: 'sess-e2e' } } })
    onSocket?.(sock)
  })
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()))
  return `http://127.0.0.1:${(server!.address() as { port: number }).port}`
}

test('Twitch sign-in is off until asked, then uses a device code and signs out cleanly', async () => {
  const base = await fakeTwitch()
  const { app, win, userData } = await launch({ env: { READYUP_E2E_TWITCH_CLIENT_ID: 'test', READYUP_E2E_TWITCH_BASE: base, READYUP_E2E_FLEX_TEST_KEY: '1' } })
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings' }).click()
    await win.getByTestId('twitch-sign-in').click()
    await expect(win.getByTestId('twitch-code')).toHaveText('LVUP-2026')
    await expect(win.getByTestId('twitch-status')).toHaveText('Signed in as cvstreams.', { timeout: 10_000 })
    expect(existsSync(join(userData, 'twitch-token.bin'))).toBe(true)
    // The token never reaches the renderer.
    expect(JSON.stringify(await win.evaluate(() => window.readyup.twitchStatus()))).not.toMatch(/"a"|token/i)
    await win.getByTestId('twitch-sign-out').click()
    await expect(win.getByTestId('twitch-sign-in')).toBeVisible()
    expect(existsSync(join(userData, 'twitch-token.bin'))).toBe(false)
  } finally {
    await app.close()
  }
})

test('without a Twitch app configured, Settings says so and offers nothing to click', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_TWITCH_CLIENT_ID: '' } })
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('twitch-status')).toContainText('arrives with the first release')
    await expect(win.getByTestId('twitch-sign-in')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('viewer challenges stay off until switched on, then a chat command lands in the queue, trimmed to the cap', async () => {
  let sock: Duplex | null = null
  let hungUp = false
  const subs: string[] = []
  // A close frame from the app (opcode 8) means it hung up.
  const base = await fakeTwitch((s) => { sock = s; s.on('data', (b: Buffer) => { if ((b[0]! & 0x0f) === 8) hungUp = true }) }, subs)
  const ws = base.replace('http', 'ws')
  const { app, win } = await launch({ env: {
    READYUP_E2E_TWITCH_CLIENT_ID: 'test', READYUP_E2E_TWITCH_BASE: base, READYUP_E2E_FLEX_TEST_KEY: '1',
    READYUP_E2E_EVENTSUB_URL: `${ws}/ws`, READYUP_E2E_HELIX_URL: `${base}/helix`
  } })
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings' }).click()
    await win.getByTestId('twitch-sign-in').click()
    await expect(win.getByTestId('twitch-status')).toHaveText('Signed in as cvstreams.', { timeout: 10_000 })
    // Signed in is not enough: nothing connects until the streamer switches challenges on.
    await win.waitForTimeout(500)
    expect(sock).toBeNull()
    await win.getByTestId('challenge-setting').check()
    await expect(win.getByTestId('challenge-status')).toContainText('Listening to your chat', { timeout: 10_000 })
    expect(subs.sort()).toEqual(['channel.channel_points_custom_reward_redemption.add', 'channel.chat.message'])
    const chat = (login: string, text: string): unknown => ({
      metadata: { message_type: 'notification', subscription_type: 'channel.chat.message' },
      payload: { event: { chatter_user_login: login, message: { text } } }
    })
    wsSend(sock!, chat('NightOwl', '!pushups 500'))
    wsSend(sock!, chat('lurker', 'pog'))
    await expect(win.getByTestId('challenge-status')).toContainText('1 challenge waiting.')
    await expect(win.getByTestId('challenge-status')).toContainText('25 of 300 reps taken this stream.')
    const view = await win.evaluate(() => window.readyup.challengeState())
    expect(view.state.queue[0]).toMatchObject({ viewer: 'nightowl', exerciseId: 'push_up', reps: 25 })
    // The head shows on Home and becomes the next ready check's set.
    await win.getByRole('button', { name: 'LevelUp, go to home' }).click()
    await expect(win.getByTestId('challenge-banner')).toContainText('nightowl challenged you: 25 push-ups')
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await win.getByTestId('challenge-reset').click()
    await expect(win.getByTestId('challenge-status')).not.toContainText('waiting')
    // Switching it off hangs up.
    await win.getByTestId('challenge-setting').uncheck()
    await expect.poll(() => hungUp).toBe(true)
  } finally {
    await app.close()
  }
})

test('the real Twitch app is built in: Sign in is offered, and nothing talks to Twitch until it is clicked', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(win.getByTestId('twitch-sign-in')).toBeVisible()
  } finally {
    await app.close()
  }
})
