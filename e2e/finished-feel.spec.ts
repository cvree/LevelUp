import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syntheticScreen } from '../packages/sim/src/screens'
import { launch, toLobby } from './app'

type Ctl = { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }
const update = (win: Page, p: object): Promise<unknown> => win.evaluate((x) => (window as unknown as Ctl).__readyup.controller.updateSettings(x), p)

/** Three sets after matches earlier today: a loss, a win and a skip, none with a focus block. */
function gamer(): string {
  const userData = join(mkdtempSync(join(tmpdir(), 'levelup-gamer-')), 'userData')
  mkdirSync(userData, { recursive: true })
  const sessions = ([['loss', 15, 15], ['win', 8, 8], ['loss', 15, 0]] as const).map(([result, target, reps], k) => {
    const at = Date.now() - (3 - k) * 5 * 60_000
    return {
      id: `g${k}`, startedAt: at - 60_000, completedAt: at, status: 'ready',
      routine: { focusMinutes: 25, exerciseId: 'push_up', reps: target, gameId: null }, task: 'Set after Overwatch 2',
      focus: { measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false }, taskResult: null,
      move: { exerciseId: 'push_up', target, cameraCounted: reps, corrections: [], override: reps ? null : { at, reason: 'other', choice: 'skip', selfReported: null, note: 'skipped' }, completedAt: at },
      launches: [], matches: [{ at, result, note: 'end screen' }]
    }
  })
  writeFileSync(join(userData, 'history.json'), JSON.stringify({ version: 1, sessions }))
  return userData
}

test('Home leads with the set for somebody who only does sets, and History reads like a match history', async () => {
  const { app, win } = await launch({ userData: gamer() })
  try {
    await toLobby(win)
    await expect(win.getByRole('heading', { name: 'Next up: 10 push-ups.' })).toBeVisible()
    await win.keyboard.press('f')
    await expect(win.getByRole('heading', { name: 'Next up: focus.' })).toBeVisible()
    await expect(win.locator('#task')).toBeFocused()

    await win.getByRole('button', { name: 'History', exact: true }).click()
    await expect(win.getByRole('heading', { name: '23 reps', exact: true })).toBeVisible()
    await expect(win.getByTestId('career')).toContainText('1–2')
    const rows = win.locator('.session-row')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText('Set skipped')
    await expect(rows.nth(0)).toContainText(/−\d+ SR/)
    await expect(rows.nth(1)).toContainText('Victory')
    await expect(rows.nth(2)).toContainText('15 push-ups')
    await expect(rows.nth(2)).toContainText('Defeat')
    // Enter on the open sheet closes it: it must never log a match by accident.
    await rows.nth(1).click()
    await expect(win.getByRole('dialog').getByRole('button', { name: 'Close' })).toBeFocused()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('dialog')).toHaveCount(0)
    await expect(win.getByTestId('career')).toContainText('1–2')
  } finally {
    await app.close()
  }
})

test('Settings: numbers and arrows move between tabs, and it reopens where you left it', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(win.getByRole('heading', { name: 'Your routine' })).toBeVisible()
    await win.keyboard.press('3')
    await expect(win.getByRole('heading', { name: 'Sets between games' })).toBeVisible()
    await win.getByRole('tab', { name: 'Alarms' }).focus()
    await win.keyboard.press('ArrowDown')
    await expect(win.getByRole('tab', { name: 'Camera and phone' })).toBeFocused()
    await expect(win.getByRole('heading', { name: 'Flex check' })).toBeVisible()
    await win.keyboard.press('Escape')
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(win.getByRole('tab', { name: 'Camera and phone' })).toHaveAttribute('aria-selected', 'true')
  } finally {
    await app.close()
  }
})

test('the alarm takes over the Rank screen, waits out camera setup, and a snoozed set leads Home', async () => {
  const d = mkdtempSync(join(tmpdir(), 'levelup-owed-'))
  const procs = join(d, 'processes.txt')
  const screen = join(d, 'screen.rgba')
  const show = (s: 'play' | 'defeat'): void => writeFileSync(screen, Buffer.from(syntheticScreen(s).data))
  writeFileSync(procs, 'explorer.exe\nOverwatch.exe\n')
  show('play')
  const { app, win } = await launch({ env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_SCREEN: screen } })
  try {
    await toLobby(win)
    await update(win, { coach: { enabled: true, everyGames: 1, workMinutes: 45, matchSound: true, sounds: false, countdownSeconds: 0, matchScreen: true, handsFree: false, resultReps: { enabled: true, win: 3, loss: 5 } } })
    await expect(win.getByTestId('coach-line')).toContainText('watching for the end screen')
    await win.getByRole('button', { name: 'Rank', exact: true }).click()
    await expect(win.getByTestId('gym-panel')).toBeVisible()
    show('defeat')
    await expect(win.getByRole('heading', { name: /TILT TAX/ })).toBeVisible()

    await win.keyboard.press('z')
    await expect(win.getByRole('heading', { name: 'One set owed.' })).toBeVisible()
    await expect(win.getByTestId('just-a-set')).toContainText('Do 5 push-ups')

    // An alarm that starts during camera setup can't take over there, so it's waiting on the way out. The ringing is
    // pretend, so it's read in one go: the next word from the main process rightly ends it.
    const shown = await win.evaluate(() => {
      const r = (window as unknown as { __readyup: { store: { getState(): { coach: object; screen: string }; setState(p: object): void }; controller: { go(s: string, back?: string): void } } }).__readyup
      const at = (): string => r.store.getState().screen
      r.controller.go('setup', 'settings')
      r.store.setState({ coach: { ...r.store.getState().coach, ringing: true } })
      const during = at()
      r.controller.go('settings')
      return [during, at()]
    })
    expect(shown).toEqual(['setup', 'alarm'])
  } finally {
    await app.close()
  }
})
