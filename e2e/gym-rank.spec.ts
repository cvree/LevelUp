import { expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blockedRequests, launch, toLobby } from './app'

type Ctl = { __readyup: { controller: { updateSettings(p: object): Promise<unknown> }; engine: { updateSim(p: object): void; setSource(s: string): Promise<void> } } }

/** Four full push-up sets earlier today: four placements played, one to go. */
function seed(): string {
  const userData = join(mkdtempSync(join(tmpdir(), 'levelup-gym-')), 'userData')
  mkdirSync(userData, { recursive: true })
  const sessions = [4, 3, 2, 1].map((k) => {
    const at = Date.now() - k * 5 * 60_000
    return {
      id: `p${k}`, startedAt: at - 60_000, completedAt: at, status: 'ready',
      routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: null }, task: '',
      focus: { measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false }, taskResult: null,
      move: { exerciseId: 'push_up', target: 10, cameraCounted: 10, corrections: [], override: null, completedAt: at },
      launches: [], matches: []
    }
  })
  writeFileSync(join(userData, 'history.json'), JSON.stringify({ version: 1, sessions }))
  return userData
}

test('gym rank: the fifth ready check places you, the Ready screen shows the SR and why, and Overwatch rank becomes a rivalry', async () => {
  const { app, win } = await launch({ userData: seed(), env: { READYUP_E2E_TIME_SCALE: '600' } })
  try {
    await toLobby(win)
    await win.evaluate(() => (window as unknown as Ctl).__readyup.controller.updateSettings({ motion: 'full' }))
    await expect(win.getByTestId('lobby-gym')).toContainText('4/5 placements')

    // Four sets and no focus: Home leads with the set, and F brings the focus block up.
    await win.keyboard.press('f')
    await win.locator('#task').fill('Chapter 5')
    await win.keyboard.press('Enter')
    await expect(win.getByText('Did you finish')).toBeVisible({ timeout: 20_000 })
    await win.keyboard.press('1')
    await expect(win.getByText("Let's set up your camera")).toBeVisible()
    await win.keyboard.press('Escape')
    await expect(win.getByTestId('move-total')).toBeVisible()
    await win.evaluate(() => {
      const r = (window as unknown as Ctl).__readyup
      r.engine.updateSim({ presetId: 'full_normal' })
      void r.engine.setSource('sim')
    })
    await expect(win.locator('.readyword')).toBeVisible({ timeout: 40_000 })

    // Placed: the takeover, then the SR panel with the reasons on chips.
    await expect(win.getByTestId('rank-burst')).toBeVisible()
    await expect(win.locator('.lvl-tag')).toHaveText('Placed')
    const gain = win.getByTestId('rank-gain')
    await expect(gain).toContainText(/Gym (Bronze|Silver|Gold) \d/)
    await expect(gain).toContainText('Full set')
    await expect(gain).toContainText('Full focus')
    await expect(gain).toContainText('Placement ×2')
    await expect(win.getByTestId('sr-gain')).toHaveText(/^\+\d+ SR$/)
    await expect(gain.locator('svg.emblem')).toBeVisible()
    // Enter still launches (or picks a game): the moment never takes the key.
    await expect(win.locator('.launch')).toBeFocused()

    await win.getByRole('button', { name: 'Not now' }).click()
    await expect(win.getByTestId('lobby-gym')).toContainText(/Gym (Bronze|Silver|Gold) \d · \d+ SR to the next division/)

    await win.getByTestId('lobby-gym').click()
    await expect(win.getByTestId('gym-name')).toHaveText(/^(Bronze|Silver|Gold) \d$/)
    await expect(win.getByTestId('gym-line')).toContainText('SR to')
    await expect(win.locator('.gym-match')).toHaveCount(4)
    await expect(win.getByTestId('gym-rivalry')).toHaveCount(0)

    await win.keyboard.press('Enter')
    await win.getByTestId('rank-tier').selectOption('diamond')
    await win.getByTestId('rank-div-4').check()
    await win.getByTestId('rank-save').click()
    await expect(win.getByTestId('gym-rivalry')).toContainText(/^Overwatch says Diamond 4\. The gym says \w+ \d\. Next stop on the way up: \w+ \d, \d+ SR away\.$/)
    expect(await blockedRequests(app)).toEqual([])
  } finally {
    await app.close()
  }
})
