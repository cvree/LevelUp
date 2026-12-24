import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toLobby } from './app'
import { syntheticScreen } from '../packages/sim/src/screens'
import { syntheticSound } from '../packages/sim/src/sounds'

type Ctl = { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }
const coachRules = (extra: object): object => ({ coach: { enabled: true, everyGames: 1, workMinutes: 45, sounds: false, countdownSeconds: 0, matchScreen: true, matchSound: true, ...extra } })

/** Skips the set, the quickest way through Move in a test. */
async function finishWithOverride(win: import('@playwright/test').Page): Promise<void> {
  await expect(win.getByTestId('move-total')).toBeVisible({ timeout: 20_000 })
  await win.keyboard.press('s')
  await win.getByRole('button', { name: 'Skip set' }).click()
}

test('work loop, switched on: with no game open the alarm takes over Home, Enter starts a set, and finishing it goes back', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_WORK_MS: '2500' } })
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }).__readyup.controller.updateSettings({ ...p, lastSetupOkAt: Date.now() }), coachRules({ ringWithoutGame: true }))
    await expect(win.getByTestId('coach-line')).toContainText('Work loop')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 10_000 })
    await expect(win.getByTestId('alarm-start')).toBeFocused()
    // Snooze is small and limited.
    await expect(win.getByTestId('alarm-snooze')).toContainText('2 left')
    await win.keyboard.press('Enter')
    await finishWithOverride(win)
    await expect(win.getByText('Set skipped. −15 SR.')).toBeVisible()
    await expect(win.locator('.lobby')).toBeVisible()
  } finally {
    await app.close()
  }
  const history = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8'))
  expect(history.sessions[0].task).toBe('Work-loop set')
  expect(history.sessions[0].focus.measuredMs).toBe(0)
})

test('by default nothing rings with no game open; on the play timer, the set comes at the match end after time is up', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-play-'))
  const procs = join(d, 'processes.txt')
  const phase = join(d, 'phase.txt')
  writeFileSync(procs, 'explorer.exe\n')
  writeFileSync(phase, '')
  const { app, win } = await launch({ env: { READYUP_E2E_WORK_MS: '500', READYUP_E2E_PLAY_MS: '2000', READYUP_E2E_PROCESSES: procs, READYUP_E2E_MATCH_PHASE: phase } })
  try {
    await toLobby(win)
    await expect(win.getByTestId('coach-line')).toHaveText('No alarms until you open a game.')
    await win.waitForTimeout(1500)
    await expect(win.locator('.alarm')).toHaveCount(0)
    // Settings: pick the play timer with the switch a person would use.
    await win.keyboard.press('Escape')
    await win.evaluate(() => (window as unknown as { __readyup: { controller: { go(s: string): void } } }).__readyup.controller.go('settings'))
    await expect(win.getByTestId('coach-without-game')).not.toBeChecked()
    await win.getByTestId('coach-ring-time').check()
    await expect(win.getByText('min of play')).toBeVisible()
    await win.evaluate(() => (window as unknown as { __readyup: { controller: { go(s: string): void } } }).__readyup.controller.go('lobby'))
    writeFileSync(phase, 'ingame\n')
    writeFileSync(procs, 'explorer.exe\nVALORANT-Win64-Shipping.exe\n')
    await expect(win.getByTestId('coach-line')).toContainText('in a match · set at the end of this match', { timeout: 8000 })
    await expect(win.locator('.alarm')).toHaveCount(0)
    writeFileSync(phase, 'menus\n')
    await expect(win.getByTestId('coach-line')).toContainText('opens in', { timeout: 5000 })
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 15_000 })
  } finally {
    await app.close()
  }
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
    // Skipping only stops this alarm: no fanfare, and the set is still owed after the next match.
    await win.evaluate(() => (window as unknown as Ctl).__readyup.controller.updateSettings({ lastSetupOkAt: Date.now() }))
    await win.keyboard.press('Enter')
    await finishWithOverride(win)
    await expect(win.getByText('The alarm is back after your next game.')).toBeVisible()
    writeFileSync(phase, 'ingame\n')
    await win.waitForTimeout(800)
    writeFileSync(phase, 'menus\n')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 5000 })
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
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings(p), coachRules({ ringWithoutGame: true }))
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
    await expect(win.getByTestId('coach-line')).toContainText('Victory · 8 push-ups opens in', { timeout: 5000 })
    await expect(win.getByRole('heading', { name: /VICTORY LAP/ })).toBeVisible({ timeout: 5000 })
    await expect(win.getByText('Victory. GG.')).toBeVisible()
    await expect(win.getByTestId('alarm-set')).toContainText('8 push-ups')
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
      await expect(win.getByRole('heading', { name: /VICTORY LAP/ })).toBeVisible({ timeout: 5000 })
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
    // The sound alone can't tell a win from a loss: the usual set, and you can say how it went.
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 5000 })
    await expect(win.getByTestId('alarm-said-loss')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('loss = more reps: the Defeat screen makes it a 15-rep set, kept in history as read from the end screen', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-defeat-'))
  const procs = join(d, 'processes.txt')
  const screen = join(d, 'screen.rgba')
  writeFileSync(procs, 'explorer.exe\nOverwatch.exe\n')
  writeFileSync(screen, Buffer.from(syntheticScreen('play').data))
  const { app, win, userData } = await launch({ env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_SCREEN: screen } })
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings({ ...p, lastSetupOkAt: Date.now() }), coachRules({}))
    await expect(win.getByTestId('coach-line')).toContainText('watching for the end screen')
    writeFileSync(screen, Buffer.from(syntheticScreen('defeat').data))
    await expect(win.getByRole('heading', { name: /TILT TAX/ })).toBeVisible({ timeout: 5000 })
    await expect(win.getByText('Defeat. It happens.')).toBeVisible()
    await expect(win.getByTestId('alarm-set')).toContainText('15 push-ups')
    await expect(win.getByText('Losses cost 15, wins cost 8.')).toBeVisible()
    // The result was read, so there's nothing to say about it.
    await expect(win.getByTestId('alarm-said-loss')).toHaveCount(0)
    await win.keyboard.press('Enter')
    await finishWithOverride(win)
    await expect(win.locator('.lobby')).toBeVisible()
  } finally {
    await app.close()
  }
  const history = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8'))
  expect(history.sessions[0].move.target).toBe(15)
  expect(history.sessions[0].matches).toEqual([expect.objectContaining({ result: 'loss', note: 'end screen' })])
})

test('when the result is unknown (the game closed), L says you lost: a 15-rep set, marked as you said', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-said-'))
  const procs = join(d, 'processes.txt')
  writeFileSync(procs, 'explorer.exe\nMarvel-Win64-Shipping.exe\n')
  const { app, win, userData } = await launch({ env: { READYUP_E2E_PROCESSES: procs } })
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings({ ...p, lastSetupOkAt: Date.now() }), coachRules({ matchScreen: false }))
    await expect(win.getByTestId('coach-line')).toContainText('Playing Marvel Rivals')
    writeFileSync(procs, 'explorer.exe\n')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 10_000 })
    await expect(win.getByTestId('alarm-set')).toContainText('10 push-ups')
    // You can own a loss (a bigger set), never claim a win (a smaller one) on your word alone.
    await expect(win.getByTestId('alarm-said-loss')).toContainText('I lost: 15')
    await expect(win.getByTestId('alarm-said-win')).toHaveCount(0)
    await win.keyboard.press('w')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible()
    await win.keyboard.press('l')
    await finishWithOverride(win)
    await expect(win.locator('.lobby')).toBeVisible()
  } finally {
    await app.close()
  }
  const history = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8'))
  expect(history.sessions[0].move.target).toBe(15)
  expect(history.sessions[0].matches).toEqual([expect.objectContaining({ result: 'loss', note: 'you said' })])
})

test('after every loss: a Victory screen lets you play on, the Defeat screen rings', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-lossmode-'))
  const procs = join(d, 'processes.txt')
  const screen = join(d, 'screen.rgba')
  writeFileSync(procs, 'explorer.exe\nOverwatch.exe\n')
  const play = Buffer.from(syntheticScreen('play').data)
  writeFileSync(screen, play)
  const { app, win } = await launch({ env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_SCREEN: screen } })
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings({ ...p, lastSetupOkAt: Date.now() }), coachRules({ ringOn: 'loss' }))
    await expect(win.getByTestId('coach-line')).toContainText('Playing Overwatch 2 · set after a loss')
    writeFileSync(screen, Buffer.from(syntheticScreen('victory').data))
    await expect(win.getByTestId('coach-line')).toContainText('or in 2 games', { timeout: 5000 })
    await expect(win.locator('.alarm')).toHaveCount(0)
    writeFileSync(screen, play)
    await win.waitForTimeout(1300)
    writeFileSync(screen, Buffer.from(syntheticScreen('defeat').data))
    await expect(win.getByRole('heading', { name: /TILT TAX/ })).toBeVisible({ timeout: 5000 })
    await expect(win.getByTestId('alarm-set')).toContainText('15 push-ups')
  } finally {
    await app.close()
  }
})

test('quitting while a game is open asks first: Enter keeps LevelUp, holding Q for 3 seconds quits', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-quit-'))
  const procs = join(d, 'processes.txt')
  writeFileSync(procs, 'explorer.exe\nOverwatch.exe\n')
  const { app, win } = await launch({ env: { READYUP_E2E_PROCESSES: procs } })
  const closed = new Promise<void>((resolve) => app.on('close', () => resolve()))
  let quit = false
  try {
    await toLobby(win)
    await win.evaluate((p) => (window as unknown as Ctl).__readyup.controller.updateSettings(p), coachRules({}))
    await expect(win.getByTestId('coach-line')).toContainText('Playing Overwatch 2')
    // Closing the window (no tray in tests, so it would quit) is held up while the game runs.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
    await expect(win.getByRole('heading', { name: 'Overwatch 2 is still open' })).toBeVisible()
    await expect(win.getByTestId('quit-keep')).toBeFocused()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('heading', { name: 'Overwatch 2 is still open' })).toHaveCount(0)
    await expect(win.locator('.lobby')).toBeVisible()
    // A tap of Q does nothing; a 3-second hold quits.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
    await expect(win.getByTestId('quit-hold')).toBeVisible()
    await win.keyboard.down('q')
    await win.waitForTimeout(400)
    await win.keyboard.up('q')
    await expect(win.getByTestId('quit-hold')).toContainText('Hold to quit anyway')
    await win.keyboard.down('q')
    await expect(win.getByTestId('quit-hold')).toContainText('Quitting in')
    await closed
    quit = true
  } finally {
    if (!quit) await app.close()
  }
})

test('with no game open, closing just quits', async () => {
  const { app, win } = await launch()
  const closed = new Promise<void>((resolve) => app.on('close', () => resolve()))
  await toLobby(win)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  await closed
})
