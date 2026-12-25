import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface Launched {
  app: ElectronApplication
  win: Page
  userData: string
  exportDir: string
  netlog: string
  dir: string
}

export async function launch(opts: { userData?: string; env?: Record<string, string>; args?: string[] } = {}): Promise<Launched> {
  const dir = mkdtempSync(join(tmpdir(), 'readyup-e2e-'))
  const userData = opts.userData ?? join(dir, 'userData')
  const exportDir = join(dir, 'exports')
  const netlog = join(dir, 'netlog.json')
  const app = await electron.launch({
    args: ['.', ...(opts.args ?? [])],
    cwd: process.cwd(),
    env: {
      ...process.env,
      READYUP_E2E: '1',
      READYUP_USER_DATA: userData,
      READYUP_E2E_EXPORT_DIR: exportDir,
      READYUP_NETLOG: netlog,
      ...opts.env
    } as Record<string, string>
  })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  return { app, win, userData, exportDir, netlog, dir }
}

export async function mainEvents(app: ElectronApplication): Promise<Array<{ type: string; data: Record<string, unknown> }>> {
  return app.evaluate(() => (globalThis as unknown as { __readyupTest: { events: () => Array<{ type: string; data: Record<string, unknown> }> } }).__readyupTest.events())
}

export async function blockedRequests(app: ElectronApplication): Promise<Array<{ url: string }>> {
  return app.evaluate(() => (globalThis as unknown as { __readyupTest: { blockedRequests: () => Array<{ url: string }> } }).__readyupTest.blockedRequests())
}

/** Skips onboarding if shown, then opens Diagnostics (which turns the camera on). */
export async function openDiagnostics(win: Page): Promise<void> {
  const skip = win.getByRole('button', { name: 'Skip setup' })
  await win.locator('.onboarding, .lobby').first().waitFor()
  if (await skip.isVisible()) await skip.click()
  await win.locator('.lobby').waitFor()
  await win.keyboard.press('Control+Shift+D')
  await win.getByRole('heading', { name: 'Diagnostics' }).waitFor()
}

/** Skips onboarding if shown and waits for the Lobby. */
export async function toLobby(win: Page): Promise<void> {
  await win.locator('.onboarding, .lobby').first().waitFor()
  const skip = win.getByRole('button', { name: 'Skip setup' })
  if (await skip.isVisible()) await skip.click()
  await win.locator('.lobby').waitFor()
}

/** Opens Settings on one of its tabs, the way a person does. */
export async function openSettings(win: Page, tab: 'Routine' | 'Games' | 'Alarms' | 'Camera and phone' | 'Streaming' | 'App and data'): Promise<void> {
  await win.getByRole('button', { name: 'Settings', exact: true }).click()
  await win.getByRole('tab', { name: tab }).click()
}

/** Waits until the pose model is ready and frames have been processed. */
export async function waitForTracking(win: Page): Promise<void> {
  await win.locator('[data-panel="model"] h2 em', { hasText: 'ready' }).waitFor({ timeout: 60_000 })
  await win.waitForFunction(() => {
    const panel = document.querySelector('[data-panel="model"]')?.textContent ?? ''
    return /Inference\s*\d/.test(panel)
  }, undefined, { timeout: 60_000 })
}

/** Picks a game, so Home's set is a ready check: the set, then the Ready screen and its Launch button. */
export async function pickGame(win: Page): Promise<void> {
  await win.evaluate(() => {
    const c = (window as unknown as { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }).__readyup.controller
    return c.updateSettings({ games: [{ id: 'ow', name: 'Overwatch 2', kind: 'url', target: 'battlenet://Pro' }], routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: 'ow' } })
  })
}

/** From Home, Enter starts the set. The first one goes through camera setup, which this passes by. */
export async function startSet(win: Page): Promise<void> {
  await win.keyboard.press('Enter')
  await win.getByRole('button', { name: 'Continue anyway' }).click()
  await win.getByTestId('move-total').waitFor()
}
