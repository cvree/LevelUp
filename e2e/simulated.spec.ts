import { expect, test } from '@playwright/test'
import { launch, openDiagnostics } from './app'

// E2, E4, D5 in the running app: the simulated skeleton drives the same counter as the camera.
test('simulated full reps count, half reps do not, there is no hand correction, reset clears', async () => {
  const { app, win } = await launch()
  try {
    await openDiagnostics(win)
    await win.getByRole('radio', { name: 'Simulated' }).click()
    await expect(win.getByTestId('camera-count')).toHaveText('3', { timeout: 20_000 })

    await expect(win.getByRole('button', { name: /Correct count/ })).toHaveCount(0)
    await win.keyboard.press('+')
    const camera = Number(await win.getByTestId('camera-count').textContent())
    expect(camera).toBeGreaterThanOrEqual(3)

    await win.getByRole('button', { name: 'Reset session' }).click()
    await expect(win.getByTestId('camera-count')).toHaveText('0')

    await win.locator('[data-panel="input"] select').nth(1).selectOption('half_reps')
    await expect(win.locator('[data-panel="replog"] .replog li').first()).toContainText('Go a little lower', { timeout: 15_000 })
    await expect(win.getByTestId('camera-count')).toHaveText('0')

    await win.locator('[data-panel="input"] select').nth(1).selectOption('arm_curls')
    await expect(win.locator('[data-panel="replog"] .replog li').first()).toContainText('push-up position', { timeout: 15_000 })
    await expect(win.getByTestId('camera-count')).toHaveText('0')
    await win.screenshot({ path: 'test-results/diagnostics-simulated.png' })
  } finally {
    await app.close()
  }
})
