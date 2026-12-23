import { expect, test, type Page } from '@playwright/test'
import { launch, toLobby } from './app'

type W = { said: string[]; __readyup: { engine: { updateSim(p: object): void; setSource(s: string): Promise<void> } } }

/** Gives the page one on-device voice and one online voice, and writes down what gets said and by which. */
async function stubVoice(win: Page): Promise<void> {
  await win.evaluate(() => {
    const w = window as unknown as W
    w.said = []
    const voices = [{ name: 'Online', lang: 'en-US', localService: false, default: true }, { name: 'PC', lang: 'en-US', localService: true, default: false }]
    Object.assign(window, { SpeechSynthesisUtterance: class { voice: { name: string } | null = null; rate = 1; constructor(public text: string) {} } })
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, cancel: () => {}, speak: (u: { text: string; voice: { name: string } }) => w.said.push(`${u.voice.name}: ${u.text}`) } })
  })
}
const said = (win: Page): Promise<string[]> => win.evaluate(() => (window as unknown as W).said)
const sim = (win: Page, presetId: string): Promise<void> => win.evaluate((id) => {
  const e = (window as unknown as W).__readyup.engine
  e.updateSim({ presetId: id })
  void e.setSource('sim')
}, presetId)

test('the set is coached out loud: corrections, then the count, with an on-device voice, and V mutes it', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_TIME_SCALE: '3000' } })
  try {
    await toLobby(win)
    await stubVoice(win)
    await win.keyboard.press('Enter')
    await expect(win.locator('.review .question')).toBeVisible({ timeout: 20_000 })
    await win.keyboard.press('2')
    await win.getByRole('button', { name: 'Continue anyway' }).click()
    await expect(win.getByTestId('voice-toggle')).toBeChecked()

    await sim(win, 'half_reps')
    await expect.poll(() => said(win), { timeout: 15_000 }).toEqual(['PC: Lower.'])
    // The camera is turned: it says so, on screen and out loud, instead of asking for more depth.
    await sim(win, 'turned_camera')
    await expect(win.getByTestId('move-hint')).toContainText('Turn your side to', { timeout: 15_000 })
    await expect.poll(() => said(win), { timeout: 15_000 }).toContain('PC: Turn your side to the camera.')
    await expect(win.getByTestId('move-total')).toHaveText('0')
    await win.screenshot({ path: 'test-results/move-turned.png' })

    await sim(win, 'full_normal')
    await expect.poll(() => said(win), { timeout: 20_000 }).toEqual(expect.arrayContaining(['PC: 1', 'PC: 2']))
    await win.keyboard.press('v')
    await expect(win.getByTestId('voice-toggle')).not.toBeChecked()
    const before = (await said(win)).length
    const total = Number(await win.getByTestId('move-total').textContent())
    await expect.poll(async () => Number(await win.getByTestId('move-total').textContent()), { timeout: 15_000 }).toBeGreaterThan(total)
    expect((await said(win)).length).toBe(before)
  } finally {
    await app.close()
  }
})
