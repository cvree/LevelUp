import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, mainEvents, toLobby } from './app'

test('auto-update: asks once (Enter says yes), downloads, then Restart now installs', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_UPDATE: 'ready:0.9.0' } })
  try {
    await toLobby(win)
    await expect(win.getByRole('heading', { name: 'Keep LevelUp up to date?' })).toBeVisible()
    await expect(win.getByTestId('update-yes')).toBeFocused()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('heading', { name: 'Keep LevelUp up to date?' })).toBeHidden()
    // Home stays about the next action: the update is one calm line with its own button.
    await expect(win.getByTestId('update-banner')).toContainText('LevelUp 0.9.0 is ready', { timeout: 10_000 })
    await expect(win.getByRole('button', { name: /Start focus/ })).toBeVisible()
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('autoupdate')).toBeChecked()
    await expect(win.getByTestId('update-status')).toContainText('LevelUp 0.9.0 is downloaded')
    // The window is open, so nothing installs by itself.
    expect((await mainEvents(app)).some((e) => e.type === 'update.install')).toBe(false)
    await win.getByRole('button', { name: 'Restart now' }).click()
    await expect.poll(async () => (await mainEvents(app)).map((e) => e.type)).toContain('update.installed_for_test')
    const install = (await mainEvents(app)).find((e) => e.type === 'update.install')
    expect(install?.data).toEqual({ version: '0.9.0', quiet: false })
  } finally {
    await app.close()
  }
  expect(JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')).autoUpdate).toBe(true)
})

test('auto-update: Not now means off, never asks again, and nothing is checked', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_UPDATE: 'ready:0.9.0' } })
  try {
    await toLobby(win)
    await win.getByTestId('update-no').click()
    await expect(win.getByRole('heading', { name: 'Keep LevelUp up to date?' })).toBeHidden()
    await win.waitForTimeout(1200)
    await expect(win.getByTestId('update-banner')).toHaveCount(0)
    const types = (await mainEvents(app)).map((e) => e.type)
    expect(types).not.toContain('update.available')
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('autoupdate')).not.toBeChecked()
    await expect(win.getByTestId('update-status')).toContainText('Updates are off')
  } finally {
    await app.close()
  }
  const { app: again, win: w2 } = await launch({ userData, env: { READYUP_E2E_UPDATE: 'ready:0.9.0' } })
  try {
    await toLobby(w2)
    await w2.waitForTimeout(800)
    await expect(w2.getByRole('heading', { name: 'Keep LevelUp up to date?' })).toHaveCount(0)
  } finally {
    await again.close()
  }
})

test('auto-update: offline says so in Settings and Home stays quiet', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_UPDATE: 'offline' } })
  try {
    await toLobby(win)
    await win.keyboard.press('Enter')
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('update-status')).toContainText("Couldn't reach GitHub. LevelUp tries again later.", { timeout: 10_000 })
    await win.getByRole('button', { name: 'Home', exact: true }).click()
    await expect(win.getByTestId('update-banner')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('a copy run from source never asks about updates', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.waitForTimeout(500)
    await expect(win.getByRole('heading', { name: 'Keep LevelUp up to date?' })).toHaveCount(0)
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('update-status')).toContainText('runs from source')
    await expect(win.getByTestId('autoupdate')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
