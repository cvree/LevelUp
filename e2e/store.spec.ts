import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainEvents, toLobby } from './app'

// The Microsoft Store package: the Store signs and updates it; its manifest startup task starts it with Windows.
test('Store copy: no self-update, no GitHub, and one start-with-Windows switch plus the Windows Settings link', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_DISTRIBUTION: 'store' } })
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('update-status')).toContainText('The Microsoft Store keeps LevelUp up to date')
    await expect(win.getByTestId('autoupdate')).toHaveCount(0)
    await expect(win.getByTestId('update-check')).toHaveCount(0)
    await expect(win.getByText(/GitHub Releases/)).toHaveCount(0)
    await expect(win.getByTestId('autostart')).toBeChecked()
    await expect(win.getByTestId('autostart-store')).toContainText('Apps, then Startup')
    await win.getByTestId('autostart').uncheck()
    await expect.poll(() => JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')).autoStart).toBe(false)
    const open = win.getByTestId('autostart-open')
    await open.focus()
    await win.keyboard.press('Enter')
    expect((await mainEvents(app)).some((e) => e.type.startsWith('update.'))).toBe(false)
  } finally {
    await app.close()
  }
})

test('Store copy: with "Only when I open it" picked, the startup launch leaves at once and opens nothing', async () => {
  // Make a finished profile with start-with-Windows switched off, the way a real user would.
  const { app: first, win, userData } = await launch({ env: { READYUP_E2E_DISTRIBUTION: 'store' } })
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings' }).click()
    await win.getByTestId('autostart').uncheck()
    await expect.poll(() => JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')).autoStart).toBe(false)
  } finally {
    await first.close()
  }
  const dir = mkdtempSync(join(tmpdir(), 'readyup-e2e-'))
  mkdirSync(join(dir, 'exports'))
  const app = await electron.launch({
    args: ['.', '--hidden'],
    cwd: process.cwd(),
    env: { ...process.env, READYUP_E2E: '1', READYUP_USER_DATA: userData, READYUP_E2E_EXPORT_DIR: join(dir, 'exports'), READYUP_E2E_DISTRIBUTION: 'store' } as Record<string, string>
  })
  const closed = new Promise<void>((resolve) => app.on('close', () => resolve()))
  await expect(closed).resolves.toBeUndefined()
  expect(app.windows().filter((w) => !w.isClosed()).length).toBe(0)
})
