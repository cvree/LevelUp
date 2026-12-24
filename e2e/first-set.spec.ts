import { expect, test } from '@playwright/test'
import { launch } from './app'

// A friend's first minute: Enter through setup, five real reps, and the fighter grows its first muscle.
test('first run ends in a real camera-counted set, before any focus block', async () => {
  const { app, win } = await launch()
  try {
    await expect(win.getByRole('heading', { name: /Match ends/ })).toBeVisible()
    for (const step of ['Pick your move.', 'What do you play?', 'When is set time?', 'Now forget about it.', 'Try it now']) {
      await win.keyboard.press('Enter')
      await expect(win.getByText(step)).toBeVisible()
    }
    await win.screenshot({ path: 'test-results/first-set-offer.png' })
    await win.keyboard.press('Enter')
    await expect(win.getByText("Let's set up your camera")).toBeVisible()
    await win.keyboard.press('Escape')
    await expect(win.getByTestId('move-total')).toHaveText('0')
    await win.evaluate(() => {
      const r = (window as unknown as { __readyup: { engine: { updateSim(p: object): void; setSource(s: string): Promise<void> } } }).__readyup
      r.engine.updateSim({ presetId: 'full_normal' })
      void r.engine.setSource('sim')
    })
    await expect(win.getByText(/5 push-ups, camera-counted\. Your fighter just grew its first muscle\./)).toBeVisible({ timeout: 40_000 })
    await win.waitForTimeout(700)
    await win.screenshot({ path: 'test-results/first-set-done.png' })
    await expect(win.getByTestId('quota-count')).toHaveText('5/30')
    await expect(win.locator('.fighter [data-part="biceps"][data-on="true"]')).toHaveCount(2)
    await expect(win.getByRole('heading', { name: 'Next up: focus.' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('backing out of the first set leaves no mark', async () => {
  const { app, win } = await launch()
  try {
    await expect(win.getByRole('heading', { name: /Match ends/ })).toBeVisible()
    for (let i = 0; i < 5; i++) await win.keyboard.press('Enter')
    await win.getByRole('button', { name: /Do 5 push-ups/ }).click()
    await expect(win.getByText("Let's set up your camera")).toBeVisible()
    await win.keyboard.press('Escape')
    await expect(win.getByTestId('move-total')).toHaveText('0')
    await win.keyboard.press('s')
    await expect(win.getByText('Leaving now costs nothing.')).toBeVisible()
    await win.getByRole('button', { name: 'Skip set' }).click()
    await expect(win.getByText('No problem. Your first set is here whenever you want it.')).toBeVisible()
    expect(await win.evaluate(() => (window as unknown as { __readyup: { store: { getState(): { history: unknown[] } } } }).__readyup.store.getState().history)).toEqual([])
  } finally {
    await app.close()
  }
})
