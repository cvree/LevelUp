import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainEvents, toLobby } from './app'
import { syntheticScreen } from '../packages/sim/src/screens'

type Ctl = { __readyup: { controller: { updateSettings(p: object): Promise<unknown> }; store: { setState(p: object): void }; engine: { updateSim(p: object): void; setSource(s: string): Promise<void> } } }
const rules = (extra: object): object => ({
  enabled: true, everyGames: 1, workLoop: true, workMinutes: 45, sounds: false, countdownSeconds: 0, matchScreen: true, matchSound: true,
  handsFree: null, resultReps: { enabled: true, win: 3, loss: 5 }, ...extra
})
const update = (win: Page, p: object): Promise<unknown> => win.evaluate((x) => (window as unknown as Ctl).__readyup.controller.updateSettings(x), p)
const sim = (win: Page, presetId = 'full_normal'): Promise<void> => win.evaluate((id) => {
  const { engine } = (window as unknown as Ctl).__readyup
  engine.updateSim({ presetId: id })
  void engine.setSource('sim')
}, presetId)
const freePort = (): Promise<number> => new Promise((resolve) => {
  const s = createServer()
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)) })
})

/** Overwatch is open; `end()` puts a result on screen. */
function overwatch(): { env: Record<string, string>; end: (r: 'victory' | 'defeat') => void } {
  const d = mkdtempSync(join(tmpdir(), 'levelup-effortless-'))
  const procs = join(d, 'processes.txt')
  const screen = join(d, 'screen.rgba')
  writeFileSync(procs, 'explorer.exe\nOverwatch.exe\n')
  writeFileSync(screen, Buffer.from(syntheticScreen('play').data))
  return { env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_SCREEN: screen }, end: (r) => writeFileSync(screen, Buffer.from(syntheticScreen(r).data)) }
}

test('defeat to done with no key pressed: the set starts in position, pays off, and the game comes back; chat sees it all', async () => {
  const ow = overwatch()
  const port = await freePort()
  const { app, win, userData } = await launch({ env: { ...ow.env, READYUP_E2E_WIDGET_PORT: String(port) } })
  const widget = async (): Promise<{ phase: string; owed: { reps: number; lost: boolean } | null; lastSet: { reps: number; skipped: boolean; flawless: boolean } | null }> => (await fetch(`http://127.0.0.1:${port}/state`)).json()
  try {
    await toLobby(win)
    await update(win, { coach: rules({ handsFree: true }), streamWidget: { enabled: true, port }, motion: 'full' })
    await expect(win.getByTestId('coach-line')).toContainText('watching for the end screen')
    await win.screenshot({ path: 'test-results/effortless-home.png' })
    ow.end('defeat')
    await expect(win.getByRole('heading', { name: /TILT TAX/ })).toBeVisible()
    await expect(win.getByTestId('alarm-cam')).toBeVisible()
    await expect.poll(async () => (await widget()).owed).toMatchObject({ reps: 5, lost: true })
    await win.waitForTimeout(1200)
    await expect(win.getByRole('heading', { name: /TILT TAX/ })).toBeVisible() // nobody in position: nothing starts
    await win.screenshot({ path: 'test-results/effortless-alarm.png' })
    await sim(win)
    await expect(win.getByTestId('move-total')).toBeVisible()
    await expect(win.getByTestId('hud-clean')).toHaveText('3 clean')
    await win.screenshot({ path: 'test-results/effortless-move.png' })
    await expect(win.getByRole('heading', { name: /TILT PAID/ })).toBeVisible()
    await expect(win.getByTestId('flawless')).toBeVisible()
    await expect(win.getByTestId('rank-gain')).toContainText('Flawless')
    await expect(win.getByTestId('hands-free-offer')).toHaveCount(0)
    await expect(win.getByTestId('set-back')).toContainText('Back to Overwatch 2')
    await win.waitForTimeout(1600)
    await win.screenshot({ path: 'test-results/effortless-done.png' })
    await expect.poll(widget).toMatchObject({ owed: null, lastSet: { skipped: false, flawless: true } })
    await expect(win.locator('.lobby')).toBeVisible()
    expect((await mainEvents(app)).filter((e) => e.type === 'coach.back')).toHaveLength(1)
  } finally {
    await app.close()
  }
  const { sessions } = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8'))
  expect(sessions[0].move).toMatchObject({ target: 5, clean: { missed: 0 } })
  expect(sessions[0].move.cameraCounted).toBeGreaterThanOrEqual(5)
})

test('the first finish offers hands-free once, Y keeps it, and reduced motion says the same things', async () => {
  const ow = overwatch()
  const { app, win } = await launch({ env: ow.env })
  try {
    await toLobby(win)
    await update(win, { coach: rules({}), lastSetupOkAt: Date.now(), motion: 'reduced' })
    await expect(win.getByTestId('coach-line')).toContainText('watching for the end screen')
    ow.end('victory')
    await expect(win.getByRole('heading', { name: /VICTORY LAP/ })).toBeVisible()
    await expect(win.getByTestId('alarm-cam')).toHaveCount(0) // the camera stays off until you say so
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('move-total')).toBeVisible()
    await sim(win)
    await expect(win.getByRole('heading', { name: /LAP DONE/ })).toBeVisible()
    await expect(win.getByTestId('hands-free-offer')).toBeVisible()
    await win.screenshot({ path: 'test-results/effortless-offer-reduced.png' })
    await win.getByRole('button', { name: /Yes, hands-free/ }).click()
    await expect(win.getByTestId('hands-free-offer')).toHaveCount(0)
    await win.getByTestId('set-back').click()
    await expect(win.locator('.lobby')).toBeVisible()
    await win.getByRole('button', { name: 'Settings' }).click()
    await expect(win.getByTestId('coach-hands-free')).toBeChecked()
  } finally {
    await app.close()
  }
})

test('just a set from Home, no focus block', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await update(win, { lastSetupOkAt: Date.now(), routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 2, gameId: null } })
    await win.getByTestId('just-a-set').click()
    await expect(win.getByTestId('move-total')).toHaveText('0')
    await sim(win)
    await expect(win.getByRole('heading', { name: /SET DONE/ })).toBeVisible()
    // You started it, so there is nothing to go back to and nothing counts down.
    await expect(win.getByTestId('set-back')).toHaveText(/^Done/)
    await win.keyboard.press('Escape')
    await expect(win.locator('.lobby')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('a snoozed defeat set is still owed: Home offers that set, not a smaller one, and chat sees the snooze', async () => {
  const ow = overwatch()
  const port = await freePort()
  const { app, win } = await launch({ env: { ...ow.env, READYUP_E2E_WIDGET_PORT: String(port) } })
  try {
    await toLobby(win)
    await update(win, { coach: rules({}), lastSetupOkAt: Date.now(), streamWidget: { enabled: true, port }, routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 2, gameId: null } })
    await expect(win.getByTestId('just-a-set')).toContainText('Do 2 push-ups')
    ow.end('defeat')
    await expect(win.getByRole('heading', { name: /TILT TAX/ })).toBeVisible()
    await win.keyboard.press('z')
    await expect(win.getByTestId('just-a-set')).toContainText('Do 5 push-ups')
    await expect.poll(async () => ((await (await fetch(`http://127.0.0.1:${port}/state`)).json()) as { owed: unknown }).owed).toMatchObject({ reps: 5, snoozes: 1, lost: true })
    await win.getByTestId('just-a-set').click()
    await expect(win.locator('.count-of')).toHaveText('/ 5')
    await win.keyboard.press('s')
    await win.getByRole('button', { name: 'Skip set' }).click()
    await expect.poll(async () => ((await (await fetch(`http://127.0.0.1:${port}/state`)).json()) as { lastSet: unknown }).lastSet).toMatchObject({ skipped: true, sr: -15 })
  } finally {
    await app.close()
  }
})
