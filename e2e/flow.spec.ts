import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch } from './app'

// The whole ready check, keyboard only, with simulated reps.
test('first run → move → ready → launch → history, using only the keyboard', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_PICK: '/tmp/Overwatch 2.lnk' } })
  try {
    // Onboarding: Enter moves through every step; the game is added with its own buttons.
    await expect(win.getByRole('heading', { name: /Match ends/ })).toBeVisible()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('heading', { name: 'Pick your move.' })).toBeVisible()
    await win.keyboard.press('Enter')
    await win.getByText('Something else').focus()
    await win.keyboard.press('Enter')
    await win.getByRole('button', { name: 'Choose a shortcut…' }).focus()
    await win.keyboard.press('Enter')
    await win.getByRole('button', { name: 'Save game' }).focus()
    await win.keyboard.press('Enter')
    await expect(win.getByText('Added Overwatch 2.')).toBeVisible()
    await expect(win.getByRole('radio', { name: /Overwatch 2/ }).first()).toBeChecked()
    await win.locator('body').click({ position: { x: 5, y: 300 } })
    for (const step of ['When is set time?', 'Now forget about it.', /Try it now/]) {
      await win.keyboard.press('Enter')
      await expect(win.getByRole('heading', { name: step })).toBeVisible()
    }
    // The last step offers a real set right away; "Not now" goes Home.
    await expect(win.getByRole('button', { name: /Do 5 push-ups/ })).toBeFocused()
    await win.keyboard.press('Shift+Tab')
    await expect(win.getByRole('button', { name: 'Not now' })).toBeFocused()
    await win.keyboard.press('Enter')

    // Home says what's next; Enter starts it. The first set goes through camera setup.
    await expect(win.getByRole('heading', { name: 'Next up: 10 push-ups.' })).toBeVisible()
    await expect(win.getByText('The camera counts. Then Overwatch 2.')).toBeVisible()
    await expect(win.getByRole('img', { name: /^Your fighter, level 1/ })).toBeVisible()
    await expect(win.getByTestId('quota-count')).toHaveText('0/30')
    await win.keyboard.press('Enter')
    await expect(win.getByText("Let's set up your camera")).toBeVisible()
    await win.keyboard.press('Escape')
    await expect(win.getByTestId('move-total')).toBeVisible()

    // Move: simulated push-ups drive the real counter until the target.
    await win.evaluate(() => {
      const r = (window as unknown as { __readyup: { engine: { updateSim(p: object): void; setSource(s: string): Promise<void> } } }).__readyup
      r.engine.updateSim({ presetId: 'full_normal' })
      void r.engine.setSource('sim')
    })
    await expect(win.locator('.readyword')).toBeVisible({ timeout: 40_000 })
    await expect(win.locator('.summary')).toContainText('10/30')
    await expect(win.locator('.summary')).toContainText('camera-counted')
    // The fighter grows from those camera-counted push-ups.
    await expect(win.getByTestId('growth-line')).toHaveText('New muscle: biceps + chest.')
    await expect(win.getByTestId('xp-gain')).toContainText('XP')
    // First ranked match: a placement, counted double.
    await expect(win.getByTestId('rank-gain')).toContainText('Placement 1 of 5')

    // Ready: Enter launches the chosen game (recorded, not opened, in tests).
    await win.keyboard.press('Enter')
    await expect(win.getByText('Opened Overwatch 2. Have a good session.')).toBeVisible()
    const launches = await app.evaluate(() => (globalThis as unknown as { __readyupTest: { launches(): Array<{ target: string }> } }).__readyupTest.launches())
    expect(launches.map((l) => l.target)).toEqual(['/tmp/Overwatch 2.lnk'])

    await win.getByRole('button', { name: 'History', exact: true }).focus()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('heading', { name: '10 reps', exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
  const history = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8'))
  expect(history.sessions).toHaveLength(1)
  const s = history.sessions[0]
  expect(s.status).toBe('ready')
  expect(s.task).toBe('Before Overwatch 2')
  expect(s.focus.measuredMs).toBe(0)
  expect(s.move.cameraCounted).toBe(10)
  expect(s.move.corrections).toEqual([])
  expect(s.launches).toHaveLength(1)
})
