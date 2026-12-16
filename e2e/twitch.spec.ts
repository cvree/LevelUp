import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { launch, toLobby } from './app'

let server: Server | null = null
test.afterEach(() => { server?.close(); server = null })

async function fakeTwitch(): Promise<string> {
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
      json(404, { body })
    })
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
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('twitch-status')).toContainText('arrives with the first release')
    await expect(win.getByTestId('twitch-sign-in')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
