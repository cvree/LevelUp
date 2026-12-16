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

test('the stream widget is off by default, then serves live state on 127.0.0.1 once switched on', async () => {
  const port = await freePort()
  const { app, win } = await launch({ env: { READYUP_E2E_WIDGET_PORT: String(port) } })
  try {
    await toLobby(win)
    await expect(fetch(`http://127.0.0.1:${port}/state`)).rejects.toThrow()

    await win.getByRole('button', { name: 'Settings' }).click()
    await win.getByLabel(/Show your ready check on stream/).check()
    await expect(win.getByText('Widget is live on this PC.')).toBeVisible()
    await expect(win.getByTestId('widget-url')).toHaveText(`http://127.0.0.1:${port}/widget`)

    const page = await fetch(`http://127.0.0.1:${port}/widget`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('LEVEL <b>UP</b>')
    await expect.poll(async () => (await (await fetch(`http://127.0.0.1:${port}/state`)).json())?.phase).toBe('idle')
    const state = await (await fetch(`http://127.0.0.1:${port}/state`)).json()
    expect(state).toMatchObject({ level: 1, streak: 0, quota: 30, quotaReps: 0 })

    await win.getByLabel(/Show your ready check on stream/).uncheck()
    await expect.poll(async () => fetch(`http://127.0.0.1:${port}/state`).then(() => 'up', () => 'down')).toBe('down')
  } finally {
    await app.close()
  }
})
