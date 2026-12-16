import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, mainEvents, toLobby } from './app'

test('the evening nudge is off by default, then fires once a day when switched on', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_NUDGE_NOW: '1' } })
  try {
    await toLobby(win)
    await win.waitForTimeout(500)
    expect((await mainEvents(app)).some((e) => e.type === 'nudge.sent')).toBe(false)

    await win.getByRole('button', { name: 'Settings' }).click()
    await win.getByTestId('nudge-setting').check()
    await expect.poll(async () => (await mainEvents(app)).filter((e) => e.type === 'nudge.sent').length).toBe(1)
    const sent = (await mainEvents(app)).find((e) => e.type === 'nudge.sent')
    expect(sent?.data.title).toBe('Your fighter misses you')
    expect(JSON.parse(readFileSync(join(userData, 'nudge-state.json'), 'utf8')).day).toBe(new Date().toDateString())

    // Toggling again the same day doesn't send a second one.
    await win.getByTestId('nudge-setting').uncheck()
    await win.getByTestId('nudge-setting').check()
    await win.waitForTimeout(500)
    expect((await mainEvents(app)).filter((e) => e.type === 'nudge.sent')).toHaveLength(1)
  } finally {
    await app.close()
  }
})
