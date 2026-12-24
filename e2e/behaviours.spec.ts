import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toLobby } from './app'

async function toMove(win: Page): Promise<void> {
  await toLobby(win)
  await win.keyboard.press('Enter')
  await expect(win.locator('.review .question')).toBeVisible({ timeout: 20_000 })
  await win.keyboard.press('2')
  await win.getByRole('button', { name: 'Continue anyway' }).click()
  await expect(win.getByTestId('move-total')).toBeVisible()
}

test('only the camera counts: no way to type or nudge a count, and a skipped set claims 0 reps', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_TIME_SCALE: '3000' } })
  try {
    await toMove(win)
    await expect(win.getByRole('button', { name: /Correct the count/ })).toHaveCount(0)
    await win.keyboard.press('+')
    await win.keyboard.press('-')
    await expect(win.getByTestId('move-total')).toHaveText('0')
    await expect(win.getByTestId('move-breakdown')).toHaveText('0 camera-counted. Only the camera counts.')
    await win.keyboard.press('s')
    await expect(win.getByRole('heading', { name: 'Skip this set?' })).toBeVisible()
    await expect(win.locator('input[type="number"]')).toHaveCount(0)
    // The next action is to keep going; skipping is the second button.
    await expect(win.getByRole('button', { name: 'Keep going' })).toBeVisible()
    await win.getByRole('button', { name: 'Skip set' }).click()
    await expect(win.locator('.readyword')).toBeVisible()
    await expect(win.locator('.ready')).toContainText('Set skipped: 0 push-ups')
    await expect(win.getByTestId('sr-gain')).toHaveText('−15 SR')
  } finally {
    await app.close()
  }
  const s = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8')).sessions[0]
  expect(s.move.cameraCounted).toBe(0)
  expect(s.move.override).toMatchObject({ choice: 'skip', selfReported: null, note: 'skipped' })
  expect(s.move.corrections).toEqual([])
})

test('system sleep pauses the focus timer and says so', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.keyboard.press('Enter')
    await expect(win.getByText('Focusing on')).toBeVisible()
    await sendPower(app, 'suspend')
    await expect(win.getByText('Paused while your PC was asleep. Resume when you\'re back.')).toBeVisible()
    await expect(win.getByRole('button', { name: /Resume/ })).toBeVisible()
  } finally {
    await app.close()
  }
})

async function sendPower(app: ElectronApplication, ev: 'suspend' | 'resume'): Promise<void> {
  await app.evaluate(({ BrowserWindow }, e) => BrowserWindow.getAllWindows()[0]!.webContents.send('platform:power', e), ev)
}

test('game links: web links are refused with a clear reason, launcher links are accepted', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await win.getByRole('button', { name: 'Paste a launcher link' }).click()
    await win.getByLabel('Name').fill('Marvel Rivals')
    await win.getByLabel('Launcher link').fill('https://example.com/game')
    await win.getByRole('button', { name: 'Save game' }).click()
    await expect(win.getByRole('alert')).toContainText('LevelUp only opens links for known game launchers')
    await win.getByLabel('Launcher link').fill('steam://rungameid/2767030')
    await win.getByRole('button', { name: 'Save game' }).click()
    await expect(win.getByText('Added Marvel Rivals.')).toBeVisible()
    await win.getByRole('button', { name: 'Test launch' }).click()
    await expect(win.getByText(/Opened Marvel Rivals/)).toBeVisible()
  } finally {
    await app.close()
  }
})

test('one-click games: a preset adds its launcher link, becomes the default, and leaves the list', async () => {
  const { app, win, userData } = await launch()
  try {
    await toLobby(win)
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    const presets = win.getByRole('group', { name: 'Add a game in one click' })
    await presets.getByRole('button', { name: /Marvel Rivals\s*Steam/ }).click()
    await expect(win.getByText(/Added Marvel Rivals\./)).toBeVisible()
    await expect(presets.getByRole('button', { name: /Marvel Rivals/ })).toHaveCount(0)
    await presets.getByRole('button', { name: /Overwatch 2\s*Battle\.net/ }).click()
    await expect(win.getByText(/Battle\.net opens on Overwatch 2/)).toBeVisible()
    await presets.getByRole('button', { name: /Overwatch 2\s*Steam/ }).click()
    await expect(win.locator('.game-list').getByText('Overwatch 2 (Steam)', { exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
  const settings = JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8'))
  expect(settings.games.map((g: { target: string }) => g.target)).toEqual(['steam://rungameid/2767030', 'battlenet://Pro', 'steam://rungameid/2357570'])
  expect(settings.routine.gameId).toBe(settings.games[0].id)
})

test('Delete everything clears history and settings and returns to first-run setup', async () => {
  const ini = join(mkdtempSync(join(tmpdir(), 'levelup-ow-')), 'Settings_v0.ini')
  const original = '[Render.13]\r\nFrameRateCap = "240"\r\n'
  writeFileSync(ini, original)
  const { app, win, userData } = await launch({ env: { READYUP_E2E_OW_SETTINGS: ini } })
  let phoneCode = ''
  try {
    await toLobby(win)
    await win.evaluate(() => window.readyup.updateSettings({ fpsLock: { overwatch: true, fps: 20 } }))
    await expect.poll(() => readFileSync(ini, 'utf8')).toContain('"20"')
    phoneCode = readFileSync(join(userData, 'phone.json'), 'utf8')
    writeFileSync(join(userData, 'history.json.corrupt-1766600000000'), '{}')
    writeFileSync(join(userData, 'twitch-token.bin'), 'x')
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await win.getByRole('button', { name: 'Delete everything…' }).click()
    await win.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click()
    await expect(win.getByRole('button', { name: 'Skip setup' })).toBeVisible()
    // Overwatch's own frame rate is back straight away, not at the next start.
    expect(readFileSync(ini, 'utf8')).toBe(original)
  } finally {
    await app.close()
  }
  // Deleting removes the settings file; if it exists again it must be a fresh, un-onboarded one.
  const path = join(userData, 'settings.json')
  if (existsSync(path)) expect(JSON.parse(readFileSync(path, 'utf8')).onboarded).toBe(false)
  for (const gone of ['history.json', 'history.json.corrupt-1766600000000', 'twitch-token.bin']) expect(existsSync(join(userData, gone)), gone).toBe(false)
  // Phones that were paired need the new code.
  expect(readFileSync(join(userData, 'phone.json'), 'utf8')).not.toBe(phoneCode)
})

test('completion moment: full motion animates; reduced motion uses the calm version', async () => {
  for (const motion of ['full', 'reduced'] as const) {
    const { app, win } = await launch({ env: { READYUP_E2E_TIME_SCALE: '3000' } })
    try {
      await toLobby(win)
      await win.getByRole('button', { name: 'Settings', exact: true }).click()
      await win.getByLabel(motion === 'full' ? 'Full motion' : 'Reduce motion').check()
      await win.getByRole('button', { name: 'Home', exact: true }).click()
      await toMove(win)
      await win.keyboard.press('s')
      await win.getByRole('button', { name: 'Skip set' }).click()
      await expect(win.locator('.ready')).toHaveClass(motion === 'full' ? /animate/ : /calm/)
      // Enter works immediately, while the animation would still be running.
      await expect(win.getByRole('button', { name: /Pick a game to launch/ })).toBeFocused()
    } finally {
      await app.close()
    }
  }
})

test('first run finds installed games, adds them, and never picks a default by itself', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-facts-'))
  const facts = join(d, 'facts.json')
  writeFileSync(facts, JSON.stringify({
    steamAppIds: [2767030],
    shortcuts: [{ name: 'VALORANT', path: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Riot Games\\VALORANT.lnk' }],
    installedNames: ['Overwatch']
  }))
  const { app, win, userData } = await launch({ env: { READYUP_E2E_INSTALL_FACTS: facts } })
  try {
    await toLobby(win)
    await expect(win.locator('.rc-play')).toContainText('No game picked')
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    const list = win.locator('.game-list')
    for (const name of ['Overwatch 2', 'VALORANT', 'Marvel Rivals']) await expect(list.getByText(name, { exact: true })).toBeVisible()
    await expect(list.getByLabel(/No game/)).toBeChecked()
    await win.getByTestId('find-games').click()
    await expect(win.getByText('No new games found.', { exact: false })).toBeVisible()
  } finally {
    await app.close()
  }
  const settings = JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8'))
  expect(settings.gamesScanned).toBe(true)
  expect(settings.routine.gameId).toBeNull()
  expect(settings.games).toHaveLength(3)
})
