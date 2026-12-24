import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import electronPath from 'electron'
import { launch, toLobby } from './app'

const INI = '[Render.13]\r\nFrameRateCap = "240"\r\nFullScreenRefresh = "144"\r\n'
const cap = (file: string): string | undefined => /FrameRateCap = "(\d+)"/.exec(readFileSync(file, 'utf8'))?.[1]

async function toMove(win: Page): Promise<void> {
  await win.keyboard.press('Enter')
  await expect(win.locator('.review .question')).toBeVisible({ timeout: 20_000 })
  await win.keyboard.press('2')
  await win.getByRole('button', { name: 'Continue anyway' }).click()
  await expect(win.getByTestId('move-total')).toBeVisible()
}

test('Overwatch FPS lock: off by default, caps a skipped set, re-locks when the game closes, restores when switched off', async () => {
  const d = mkdtempSync(join(tmpdir(), 'levelup-ow-'))
  const ini = join(d, 'Settings_v0.ini')
  const procs = join(d, 'processes.txt')
  writeFileSync(ini, INI)
  writeFileSync(procs, '')
  const { app, win } = await launch({ env: { READYUP_E2E_TIME_SCALE: '3000', READYUP_E2E_OW_SETTINGS: ini, READYUP_E2E_PROCESSES: procs } })
  try {
    await toLobby(win)
    expect(cap(ini)).toBe('240')
    await win.evaluate(() => window.readyup.updateSettings({ games: [{ id: 'ow', name: 'Overwatch 2', kind: 'url', target: 'battlenet://Pro' }], routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: 'ow' }, coach: { enabled: false, everyGames: 1, ringOn: 'games', playMinutes: 45, ringWithoutGame: false, workMinutes: 45, firstWorkMinutes: 60, handsFree: null, sounds: true, countdownSeconds: 10, matchScreen: true, matchSound: true, resultReps: { enabled: true, win: 8, loss: 15 } } }))
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await win.getByTestId('fps-lock-setting').check()
    await expect(win.getByTestId('fps-lock-status')).toContainText('Locked at 20 FPS')
    expect(cap(ini)).toBe('20')
    expect(readFileSync(ini, 'utf8')).toContain('FullScreenRefresh = "144"\r\n')
    await win.getByRole('button', { name: 'LevelUp, go to home' }).click()
    await win.locator('.lobby').waitFor()
    await win.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

    // Skip the set: Overwatch opens capped and the app says why.
    await toMove(win)
    await win.keyboard.press('s')
    await expect(win.getByText('Your game opens capped until you finish a set.')).toBeVisible()
    await win.getByRole('button', { name: 'Skip set' }).click()
    await expect(win.locator('.readyword')).toBeVisible()
    await win.keyboard.press('Enter')
    await expect(win.getByText('Opened Overwatch 2 at 20 FPS, because the set was skipped.')).toBeVisible()
    expect(cap(ini)).toBe('20')

    // The game runs, then closes: the next game has to be earned.
    writeFileSync(procs, 'explorer.exe\noverwatch.exe\n')
    await win.waitForTimeout(600)
    writeFileSync(procs, 'explorer.exe\n')
    await expect(win.getByText(/Overwatch closed. Your next game is locked at 20 FPS/)).toBeVisible({ timeout: 5000 })

    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await win.getByTestId('fps-lock-setting').uncheck()
    await expect.poll(() => readFileSync(ini, 'utf8')).toBe(INI)
  } finally {
    await app.close()
  }
})

test('Overwatch FPS lock: switched off mid-game, the frame rate comes back when the game closes', async () => {
  const d = mkdtempSync(join(tmpdir(), 'levelup-ow-'))
  const ini = join(d, 'Settings_v0.ini')
  const procs = join(d, 'processes.txt')
  writeFileSync(ini, INI)
  writeFileSync(procs, '')
  const { app, win } = await launch({ env: { READYUP_E2E_OW_SETTINGS: ini, READYUP_E2E_PROCESSES: procs } })
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await win.getByTestId('fps-lock-setting').check()
    await expect.poll(() => cap(ini)).toBe('20')
    writeFileSync(procs, 'overwatch.exe\n')
    await win.getByTestId('fps-lock-setting').uncheck()
    await win.waitForTimeout(600)
    // Overwatch writes the settings it started with as it exits.
    writeFileSync(ini, INI.replace('"240"', '"20"'))
    writeFileSync(procs, '')
    await expect.poll(() => readFileSync(ini, 'utf8')).toBe(INI)
  } finally {
    await app.close()
  }
})

test('uninstalling: --restore-games puts the frame rate back and exits without a window', async () => {
  const d = mkdtempSync(join(tmpdir(), 'levelup-ow-'))
  const ini = join(d, 'Settings_v0.ini')
  writeFileSync(ini, INI)
  const { app, win, userData } = await launch({ env: { READYUP_E2E_OW_SETTINGS: ini } })
  try {
    await toLobby(win)
    await win.evaluate(() => window.readyup.updateSettings({ fpsLock: { overwatch: true, fps: 20 } }))
    await expect.poll(() => cap(ini)).toBe('20')
  } finally {
    await app.close()
  }
  const run = spawnSync(electronPath as unknown as string, ['.', '--restore-games', '--no-sandbox'], {
    timeout: 30_000, env: { ...process.env, READYUP_E2E: '1', READYUP_USER_DATA: userData, READYUP_E2E_OW_SETTINGS: ini }
  })
  expect(run.status).toBe(0)
  expect(readFileSync(ini, 'utf8')).toBe(INI)
})
