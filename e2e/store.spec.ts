import { expect, test } from '@playwright/test'
import { launch, mainEvents, toLobby } from './app'

// The Microsoft Store package: the Store signs and updates it, and Windows owns "start with Windows".
test('Store copy: no self-update, no GitHub, and the startup switch points to Windows Settings', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_DISTRIBUTION: 'store' } })
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('update-status')).toContainText('The Microsoft Store keeps LevelUp up to date')
    await expect(win.getByTestId('autoupdate')).toHaveCount(0)
    await expect(win.getByTestId('update-check')).toHaveCount(0)
    await expect(win.getByText(/GitHub Releases/)).toHaveCount(0)
    await expect(win.getByTestId('autostart')).toHaveCount(0)
    await expect(win.getByTestId('autostart-store')).toContainText('Apps, then Startup')
    const open = win.getByTestId('autostart-open')
    await open.focus()
    await win.keyboard.press('Enter')
    expect((await mainEvents(app)).some((e) => e.type.startsWith('update.'))).toBe(false)
  } finally {
    await app.close()
  }
})
