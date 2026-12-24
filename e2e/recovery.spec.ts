import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, startSet, toLobby } from './app'

const sessions = (userData: string): Array<{ status: string; move: { cameraCounted: number }; focus: { measuredMs: number } }> =>
  JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8')).sessions

/** Real counting, from simulated push-ups, until the count reaches `reps`. */
async function count(win: Page, reps: number): Promise<void> {
  await win.evaluate(() => {
    const r = (window as unknown as { __readyup: { engine: { updateSim(p: object): void; setSource(s: string): Promise<void> } } }).__readyup
    r.engine.updateSim({ presetId: 'full_normal' })
    void r.engine.setSource('sim')
  })
  await expect.poll(async () => Number(await win.getByTestId('move-total').textContent()), { timeout: 20_000 }).toBeGreaterThanOrEqual(reps)
}

test('a crash mid-set keeps the reps the camera counted', async () => {
  const first = await launch()
  await toLobby(first.win)
  await startSet(first.win)
  await count(first.win, 2)
  const proc = first.app.process()
  const exited = new Promise((resolve) => proc.once('exit', resolve))
  // A crash takes the helper processes down with the app. On Windows, killing only the main process
  // leaves them running and holding the single-instance lock, so end the whole tree there.
  if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' })
  else proc.kill('SIGKILL')
  await exited

  let second: Awaited<ReturnType<typeof launch>> | null = null
  let lastError: unknown = null
  for (let attempt = 0; attempt < 5 && !second; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500))
    second = await launch({ userData: first.userData }).catch((e: unknown) => {
      lastError = e
      return null
    })
  }
  if (!second) throw new Error(`LevelUp did not restart after the crash: ${String(lastError)}`)
  try {
    await expect(second.win.getByRole('heading', { name: 'Pick up where you left off.' })).toBeVisible()
    await expect(second.win.getByText(/of 10 push-ups done\. Your reps are safe\./)).toBeVisible()
    await second.win.keyboard.press('Enter')
    await expect.poll(async () => Number(await second!.win.getByTestId('move-total').textContent())).toBeGreaterThanOrEqual(2)
  } finally {
    await second.app.close()
  }
})

test('a clean quit mid-set keeps it; Discard records the reps as ended early', async () => {
  const first = await launch()
  await toLobby(first.win)
  await startSet(first.win)
  await count(first.win, 1)
  await first.app.close()

  const second = await launch({ userData: first.userData })
  try {
    await second.win.getByRole('button', { name: 'Discard' }).click()
    await expect(second.win.getByRole('heading', { name: 'Next up: 10 push-ups.' })).toBeVisible()
  } finally {
    await second.app.close()
  }
  expect(sessions(first.userData)).toHaveLength(1)
  expect(sessions(first.userData)[0]!.status).toBe('ended_early')
  expect(sessions(first.userData)[0]!.move.cameraCounted).toBeGreaterThanOrEqual(1)
})

test('updating mid-study: a session saved by the old focus timer opens at its set, and its minutes stay in history', async () => {
  const userData = join(mkdtempSync(join(tmpdir(), 'levelup-old-')), 'userData')
  mkdirSync(userData, { recursive: true })
  const at = Date.now() - 60 * 60_000
  writeFileSync(join(userData, 'active-session.json'), JSON.stringify({
    version: 1, id: 'old', createdAt: at, savedAt: at + 12 * 60_000, routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: null }, task: 'Essay outline', phase: 'focus',
    focus: { targetMs: 25 * 60_000, accumulatedMs: 0, runningSince: at, startedAt: at, endedAt: null, endedEarly: false, pauses: [] }, taskResult: null,
    move: { exerciseId: 'push_up', target: 10, cameraCounted: 0, corrections: [], override: null, completedAt: null }, readyAt: null
  }))
  const { app, win } = await launch({ userData })
  try {
    await toLobby(win)
    await expect(win.getByRole('heading', { name: 'Pick up where you left off.' })).toBeVisible()
    await win.getByRole('button', { name: 'Discard' }).click()
    await win.getByRole('button', { name: 'History', exact: true }).click()
    await expect(win.locator('.session-row')).toContainText('Essay outline · 12:00 focused')
  } finally {
    await app.close()
  }
  expect(sessions(userData)[0]!.focus.measuredMs).toBe(12 * 60_000)
})
