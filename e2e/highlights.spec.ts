import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blockedRequests, launch, mainEvents, openSettings, toLobby } from './app'

type Ctl = { __readyup: { controller: { updateSettings(p: object): Promise<unknown> }; engine: { updateSim(p: object): void; setSource(s: string): Promise<void>; baseCount: number } } }
const KEY = { READYUP_E2E_FLEX_TEST_KEY: '1' }
const update = (win: Page, p: object): Promise<unknown> => win.evaluate((x) => (window as unknown as Ctl).__readyup.controller.updateSettings(x), p)
const quick = { lastSetupOkAt: Date.now(), routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 5, gameId: null } }
const sim = (win: Page): Promise<void> => win.evaluate(() => {
  const { engine } = (window as unknown as Ctl).__readyup
  engine.updateSim({ presetId: 'full_normal' })
  void engine.setSource('sim')
})
const isVideo = (f: string): boolean => { const h = readFileSync(f).subarray(0, 8); return h.toString('latin1', 4, 8) === 'ftyp' || h.readUInt32BE(0) === 0x1a45dfa3 }
const clips = (win: Page): Promise<number> => win.evaluate(() => window.readyup.highlightsState().then((s) => s.clips.length))

async function simSet(win: Page, during?: () => Promise<void>): Promise<void> {
  await win.getByTestId('just-a-set').click()
  await win.getByTestId('move-total').waitFor()
  await sim(win)
  await during?.()
  await expect(win.getByTestId('set-done')).toBeVisible({ timeout: 40_000 })
  await win.keyboard.press('Escape')
  await win.locator('.lobby').waitFor()
}

test('off until asked: nothing is filmed, then the offer turns it on and the end of a set is filmed, marked and encrypted', async () => {
  const { app, win, userData, exportDir } = await launch({ env: KEY })
  try {
    await toLobby(win)
    await update(win, quick)
    await simSet(win, () => expect(win.getByTestId('filming')).toHaveCount(0))
    expect(existsSync(join(userData, 'highlights'))).toBe(false)
    const refused = await win.evaluate(() => window.readyup.highlightsAdd(new Uint8Array(5000), { id: '1765000000000', at: 1, sessionId: 's', exerciseId: 'push_up', reps: 1, result: null, flawless: false, hits: [1], seconds: 2, focus: { x: 0, y: 0 } }))
    expect(refused).toBe(false)

    await expect(win.getByTestId('highlights-offer')).toBeVisible()
    await win.screenshot({ path: 'test-results/highlights-offer.png' })
    await win.getByTestId('highlights-yes').click()
    await expect(win.getByTestId('highlights-offer')).toHaveCount(0)
    await simSet(win, async () => {
      await expect(win.getByTestId('filming')).toHaveText('Films the last 3')
      await expect(win.getByTestId('filming')).toHaveText('Filming')
      await win.screenshot({ path: 'test-results/highlights-filming.png' })
    })
    await expect.poll(() => clips(win)).toBe(1)
    const files = readdirSync(join(userData, 'highlights')).map((f) => join(userData, 'highlights', f))
    expect(files).toHaveLength(3)
    expect(files.filter(isVideo)).toEqual([])

    // One now, from what's there; it plays, it's a real file, and the week's own video still comes.
    await win.keyboard.press('v')
    await expect(win.getByTestId('highlights-next')).toContainText('1 set filmed this week')
    await win.getByTestId('highlights-make').click()
    await expect(win.getByRole('progressbar', { name: 'Making the video' })).toBeVisible()
    await expect(win.getByTestId('highlights-video')).toBeVisible({ timeout: 60_000 })
    await win.getByTestId('highlights-reveal').click()
    await expect(win.getByTestId('highlights-status')).toContainText('-so-far')
    await win.screenshot({ path: 'test-results/highlights-sheet.png' })
    const made = readdirSync(exportDir)
    expect(made).toHaveLength(1)
    expect(isVideo(join(exportDir, made[0]!))).toBe(true)
    expect(await win.evaluate(() => window.readyup.highlightsState().then((s) => s.made))).toEqual([])
    expect(await blockedRequests(app)).toEqual([])
    await win.keyboard.press('Escape')

    // Settings: off stops filming, and the waiting clips can go.
    await openSettings(win, 'Camera and phone')
    await expect(win.getByTestId('highlights-setting')).toBeChecked()
    await win.getByTestId('highlights-setting').scrollIntoViewIfNeeded()
    await win.screenshot({ path: 'test-results/highlights-settings.png' })
    await win.getByTestId('highlights-delete').click()
    await win.getByTestId('highlights-delete-confirm').click()
    await expect.poll(() => clips(win)).toBe(0)
    await win.getByTestId('highlights-setting').uncheck()
    await expect.poll(() => win.evaluate(() => window.readyup.getSettings().then((s) => s.highlights.enabled))).toBe(false)
  } finally {
    await app.close()
  }
})

test('when the week is over the video makes itself, with the window hidden, and Home says so', async () => {
  const userData = join(mkdtempSync(join(tmpdir(), 'levelup-hl-')), 'userData')
  const first = await launch({ userData, env: KEY })
  try {
    await toLobby(first.win)
    await update(first.win, { ...quick, highlights: { enabled: true, look: 'bones' } })
    await simSet(first.win)
    await expect.poll(() => clips(first.win)).toBe(1)
  } finally {
    await first.app.close()
  }
  // Eight days pass.
  const back = 8 * 86_400_000
  const indexFile = join(userData, 'highlights', 'index.json')
  const index = JSON.parse(readFileSync(indexFile, 'utf8'))
  for (const c of index.clips) c.at -= back
  writeFileSync(indexFile, JSON.stringify(index))
  const historyFile = join(userData, 'history.json')
  const history = JSON.parse(readFileSync(historyFile, 'utf8'))
  for (const s of history.sessions) { s.completedAt -= back; s.startedAt -= back }
  writeFileSync(historyFile, JSON.stringify(history))

  const { app, win, exportDir } = await launch({ userData, env: KEY })
  try {
    await win.locator('.lobby').waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide())
    await expect.poll(async () => (await mainEvents(app)).filter((e) => e.type === 'highlights.made').map((e) => e.data.key), { timeout: 60_000 }).toContainEqual(expect.stringMatching(/^week-/))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.show())
    await expect(win.getByTestId('highlights-ready')).toBeVisible()
    await win.screenshot({ path: 'test-results/highlights-ready.png' })
    const file = readdirSync(exportDir).find((f) => f.startsWith('levelup-week-'))!
    // A hidden window still draws: the video has moving pictures and its full length, not one frozen frame.
    expect(readFileSync(join(exportDir, file)).length).toBeGreaterThan(300_000)
    await win.keyboard.press('v')
    const v = win.getByTestId('highlights-video')
    await expect(v).toBeVisible()
    const size = await v.evaluate(async (el: HTMLVideoElement) => {
      if (el.readyState < 1) await new Promise((r) => el.addEventListener('loadedmetadata', r, { once: true }))
      return [el.videoWidth, el.videoHeight]
    })
    expect(size).toEqual([1080, 1920])
    await expect(win.getByTestId('highlights-ready')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
