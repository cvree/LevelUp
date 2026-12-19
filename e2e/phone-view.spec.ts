import { expect, test } from '@playwright/test'
import { createServer } from 'node:net'
import { launch, toLobby } from './app'

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer()
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port
      s.close(() => resolve(port))
    })
  })
}

test('the phone view is off by default, then pairs by QR code and serves live state on the home network', async () => {
  const port = await freePort()
  const { app, win } = await launch({ env: { READYUP_E2E_PHONE_PORT: String(port), READYUP_E2E_PHONE_HOST: '127.0.0.1' } })
  try {
    await toLobby(win)
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()

    await win.getByRole('button', { name: 'Settings' }).click()
    await win.getByLabel(/See your ready check on your phone/).check()
    await expect(win.getByText(/Phone view is on/)).toBeVisible()
    await expect(win.getByTestId('phone-qr')).toBeVisible()
    // The secret part of the link is hidden on screen.
    await expect(win.getByTestId('phone-url')).toHaveText(new RegExp(`^http://[\\d.]+:${port}/p/••••/$`))

    const st = await win.evaluate(() => window.readyup.phoneStatus())
    const url = st.url!
    expect(url).toMatch(new RegExp(`^http://[\\d.]+:${port}/p/[A-Za-z0-9_-]{32}/$`))
    const page = await fetch(url)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('apple-mobile-web-app-capable')
    await expect.poll(async () => (await (await fetch(`${url}state`)).json())?.phase).toBe('idle')
    expect(await (await fetch(`${url}state`)).json()).toMatchObject({ level: 1, streak: 0, quota: 30, quotaReps: 0 })
    expect((await fetch(`http://127.0.0.1:${port}/state`)).status).toBe(404)
    expect((await fetch(`${url}icon.png`)).headers.get('content-type')).toBe('image/png')

    await win.getByRole('button', { name: 'New code' }).click()
    await expect.poll(async () => (await fetch(`${url}state`)).status).toBe(404)

    await win.getByLabel(/See your ready check on your phone/).uncheck()
    await expect.poll(async () => fetch(`http://127.0.0.1:${port}/`).then(() => 'up', () => 'down')).toBe('down')
  } finally {
    await app.close()
  }
})
