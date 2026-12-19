import { expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toLobby } from './app'

const DAY = 86_400_000

/** One big day of sit-ups (enough for the six-pack), `daysAgo` days ago, then nothing since. */
function seedHistory(userData: string, daysAgo: number, reps: number): void {
  mkdirSync(userData, { recursive: true })
  const noon = new Date()
  noon.setHours(12, 0, 0, 0)
  const at = noon.getTime() - daysAgo * DAY
  const session = {
    id: 'seed', startedAt: at - 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId: 'sit_up', reps: 20, gameId: null }, task: '',
    focus: { measuredMs: 25 * 60_000, targetMs: 25 * 60_000, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId: 'sit_up', target: reps, cameraCounted: reps, corrections: [], override: null, completedAt: at },
    launches: [], matches: []
  }
  writeFileSync(join(userData, 'history.json'), JSON.stringify({ version: 1, sessions: [session] }))
}

test('decay: after missed days Home says what shrank, shows the ghost of your gains, and the way back', async () => {
  const userData = join(mkdtempSync(join(tmpdir(), 'readyup-decay-')), 'userData')
  seedHistory(userData, 6, 320)
  const { app, win } = await launch({ userData })
  try {
    await toLobby(win)
    const decay = win.getByTestId('decay')
    // Six days ago, then five missed days; the streak freeze earned by doubling the quota covers the first.
    await expect(decay).toContainText('4 missed days. Shrank')
    await expect(decay).toContainText('Lost: six-pack. It comes back.')
    await expect(decay).toContainText(/your next \d+ core reps rebuild double/)
    await expect(decay).toContainText('shrinks 6% more tonight')
    await expect(win.getByTestId('fighter-ghost').locator('ellipse').first()).toBeAttached()
  } finally {
    await app.close()
  }
})

test('a fighter at its best shows no decay', async () => {
  const userData = join(mkdtempSync(join(tmpdir(), 'readyup-decay-')), 'userData')
  seedHistory(userData, 0, 40)
  const { app, win } = await launch({ userData })
  try {
    await toLobby(win)
    await expect(win.locator('.fighter-card')).toBeVisible()
    await expect(win.getByTestId('decay')).toHaveCount(0)
    await expect(win.getByTestId('fighter-ghost')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
