import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toLobby } from './app'
import { syntheticScreen } from '../packages/sim/src/screens'
import { syntheticSound } from '../packages/sim/src/sounds'

type Ctl = { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }
const coachRules = (extra: object): object => ({ coach: { enabled: true, everyGames: 1, workLoop: true, workMinutes: 45, sounds: false, countdownSeconds: 0, matchScreen: true, matchSound: true, ...extra } })

/** Skips the set with an override, the quickest way through Move in a test. */
async function finishWithOverride(win: import('@playwright/test').Page): Promise<void> {
  await expect(win.getByTestId('move-total')).toBeVisible({ timeout: 20_000 })
  await win.keyboard.press('o')
  await win.getByLabel('Injury').check()
  await win.getByRole('button', { name: 'Use override' }).click()
}

test('work loop: with no game open the alarm takes over Home, Enter starts a set, and finishing it goes back', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_WORK_MS: '2500' } })
  try {
    await toLobby(win)
    await win.evaluate(() => (window as unknown as { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }).__readyup.controller.updateSettings({ lastSetupOkAt: Date.now() }))
    await expect(win.getByTestId('coach-line')).toContainText('Work loop')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 10_000 })
    await expect(win.getByTestId('alarm-start')).toBeFocused()
    // Snooze is small and limited.
    await expect(win.getByTestId('alarm-snooze')).toContainText('2 left')
    await win.keyboard.press('Enter')
    await finishWithOverride(win)
    await expect(win.getByText('Set logged as an override. Back to it.')).toBeVisible()
    await expect(win.locator('.lobby')).toBeVisible()
  } finally {
    await app.close()
  }
  const history = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8'))
  expect(history.sessions[0].task).toBe('Work-loop set')
  expect(history.sessions[0].focus.measuredMs).toBe(0)
})

test('VALORANT: never rings mid-match, rings when the match ends, and Home says what it is waiting for', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-coach-'))
  const procs = join(d, 'processes.txt')
  const phase = join(d, 'phase.txt')
  writeFileSync(procs, 'explorer.exe\n')
  writeFileSync(phase, '')
  const { app, win } = await launch({ env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_MATCH_PHASE: phase } })
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings(p), coachRules({}))
    writeFileSync(procs, 'explorer.exe\nVALORANT-Win64-Shipping.exe\n')
    writeFileSync(phase, 'ingame\n')
    await expect(win.getByTestId('coach-line')).toContainText('Playing VALORANT · in a match · set after this game')
    await win.waitForTimeout(800)
    await expect(win.locator('.alarm')).toHaveCount(0)
    writeFileSync(phase, 'menus\n')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 5000 })
    await expect(win.getByText('Game over. Get up.')).toBeVisible()
    // Queued straight into the next match: the alarm stops until that one ends.
    writeFileSync(phase, 'ingame\n')
    await expect(win.locator('.lobby')).toBeVisible({ timeout: 5000 })
  } finally {
    await app.close()
  }
})

test('the alarm never interrupts a focus block', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_WORK_MS: '3000' } })
  try {
    await toLobby(win)
    await win.keyboard.press('Enter')
    await expect(win.locator('.focus')).toBeVisible()
    await win.waitForTimeout(4000)
    await expect(win.locator('.alarm')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('Overwatch 2: the Victory screen starts a short countdown, then the alarm; "Still in a match" takes it back', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-screen-'))
  const procs = join(d, 'processes.txt')
  const screen = join(d, 'screen.rgba')
  writeFileSync(procs, 'explorer.exe\n')
  writeFileSync(screen, Buffer.from(syntheticScreen('play').data))
  const { app, win } = await launch({ env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_SCREEN: screen } })
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings(p), coachRules({ countdownSeconds: 2 }))
    writeFileSync(procs, 'explorer.exe\nOverwatch.exe\n')
    await expect(win.getByTestId('coach-line')).toContainText('Playing Overwatch 2 · set after this game · watching for the end screen')
    // Gameplay never rings.
    await win.waitForTimeout(800)
    await expect(win.locator('.alarm')).toHaveCount(0)
    writeFileSync(screen, Buffer.from(syntheticScreen('victory').data))
    await expect(win.getByTestId('coach-line')).toContainText('GG · your set opens in', { timeout: 5000 })
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 5000 })
    await expect(win.getByText('Game over. Get up.')).toBeVisible()
    // A false alarm: M takes it back, and the same screen doesn't ring again right away.
    await win.keyboard.press('m')
    await expect(win.locator('.lobby')).toBeVisible()
    await expect(win.getByText('Back to your match')).toBeVisible()
    await win.waitForTimeout(1500)
    await expect(win.locator('.alarm')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('Overwatch 2: two screen-confirmed ends teach the end sound, then the sound alone ends a match', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-sound-'))
  const procs = join(d, 'processes.txt')
  const screen = join(d, 'screen.rgba')
  writeFileSync(procs, 'explorer.exe\nOverwatch.exe\n')
  const play = Buffer.from(syntheticScreen('play').data)
  writeFileSync(screen, play)
  const { app, win, userData } = await launch({ env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_SCREEN: screen } })
  type L = { __readyup: { listener: { feed(f: number[]): void } } }
  const feed = async (frames: number[][]): Promise<void> => {
    await win.evaluate((fs) => { for (const f of fs) (window as unknown as L).__readyup.listener.feed(f) }, frames)
  }
  // The end of a match, as the page would hear it: 3 s of game, then the sting.
  const ending = (seed: number): number[][] => [...syntheticSound('noise', 30, seed), ...syntheticSound('victory', 20, seed + 50)]
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings({ ...p, lastSetupOkAt: Date.now() }), coachRules({}))
    await expect(win.getByTestId('coach-line')).toContainText('watching for the end screen')
    for (const seed of [1, 2]) {
      await feed(ending(seed))
      writeFileSync(screen, Buffer.from(syntheticScreen('victory').data))
      await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 5000 })
      writeFileSync(screen, play)
      await win.waitForTimeout(1800)
      await win.keyboard.press('Enter')
      await finishWithOverride(win)
      await expect(win.locator('.lobby')).toBeVisible()
    }
    const saved = JSON.parse(readFileSync(join(userData, 'sound-prints.json'), 'utf8'))
    expect(saved.games.overwatch2[0].count).toBe(2)
    expect(saved.games.overwatch2[0].frames).toHaveLength(20)
    // Exclusive full screen: the screen check sees nothing, but the sound ends the match.
    writeFileSync(screen, '')
    await win.waitForTimeout(1200)
    await feed(ending(3))
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 5000 })
  } finally {
    await app.close()
  }
})
