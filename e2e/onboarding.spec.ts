import { expect, test, type Page } from '@playwright/test'
import { launch, openSettings } from './app'

interface Hooks { store: { getState(): { settings: Record<string, never> } }; controller: { updateSettings(p: object): Promise<unknown> } }
const settings = (win: Page): Promise<Record<string, unknown>> => win.evaluate(() => (window as unknown as { __readyup: Hooks }).__readyup.store.getState().settings)
/** A fingerprint of the picture on screen, to tell playing from still. */
const picture = (win: Page): Promise<string> => win.locator('.demo canvas').evaluate((c) => (c as HTMLCanvasElement).toDataURL())
const heading = (win: Page, name: string | RegExp): Promise<void> => expect(win.getByRole('heading', { name })).toBeVisible()

// cv, 2026-12-24: "when user uses app first time they must get utterly onboarded ... videos ... with instructions and user choices".
test('every step plays its own demo, and number keys make the choices', async () => {
  const { app, win } = await launch()
  try {
    const demo = win.getByTestId('demo')
    await heading(win, /Match ends/)
    await expect(demo).toHaveAttribute('data-clip', 'loop')
    await expect(demo).toHaveAttribute('data-playing', 'true')
    const first = await picture(win)
    await expect.poll(() => picture(win)).not.toBe(first)

    await win.keyboard.press('Enter')
    await expect(demo).toHaveAttribute('data-clip', 'move')
    await win.keyboard.press('4')
    await expect(win.getByRole('radio', { name: /Sit-ups/ })).toBeChecked()
    // The demo follows the pick: sit-ups go up first.
    await expect(demo.getByText('All the way up')).toBeVisible()

    await win.keyboard.press('Enter')
    await expect(demo).toHaveAttribute('data-clip', 'game')
    // A click on a card, then Enter: the card must not swallow it.
    await win.locator('.onb-choice', { hasText: 'Marvel Rivals' }).click()
    await expect(win.getByRole('radio', { name: /Marvel Rivals/ })).toBeChecked()
    await expect(demo.getByText('You open Marvel Rivals')).toBeVisible()

    await win.keyboard.press('Enter')
    await expect(demo).toHaveAttribute('data-clip', 'when')
    await win.keyboard.press('3')
    await expect(demo.getByText('You lose: set time')).toBeVisible()
    await win.keyboard.press('4')
    await win.getByRole('button', { name: 'Decrease Play time before a set' }).click()
    await expect(demo.getByText('40 minutes of play')).toBeVisible()

    await win.getByRole('button', { name: /Continue/ }).click()
    await expect(demo).toHaveAttribute('data-clip', 'hidden')
    // Starting with the PC is the one card. The other way is there for whoever looks for it.
    const quiet = win.getByTestId('only-when-opened')
    await expect(quiet).toBeHidden()
    await win.getByText('Other ways to start').click()
    await quiet.check()
    await expect(quiet).toBeChecked()

    await win.keyboard.press('Enter')
    await expect(demo).toHaveAttribute('data-clip', 'camera')
    await win.keyboard.press('2')
    await heading(win, 'Use your phone as a camera')
    await win.keyboard.press('Escape')
    await expect(win.getByRole('button', { name: /Do 5 sit-ups/ })).toBeFocused()

    expect(await settings(win)).toMatchObject({
      autoStart: false,
      routine: { exerciseId: 'sit_up' },
      games: [{ name: 'Marvel Rivals' }],
      coach: { enabled: true, ringOn: 'time', playMinutes: 40, ringWithoutGame: false },
      phoneCamera: { enabled: false }
    })
  } finally {
    await app.close()
  }
})

test('with reduced motion the demos hold still, one picture per instruction, and only play when asked', async () => {
  const { app, win } = await launch()
  try {
    await heading(win, /Match ends/)
    await win.evaluate(() => (window as unknown as { __readyup: Hooks }).__readyup.controller.updateSettings({ motion: 'reduced' }))
    const demo = win.getByTestId('demo')
    await expect(demo).toHaveAttribute('data-playing', 'false')
    const one = await picture(win)
    await win.waitForTimeout(500)
    expect(await picture(win)).toBe(one)
    await demo.getByRole('button', { name: /You do a quick set/ }).click()
    expect(await picture(win)).not.toBe(one)
    await demo.getByRole('button', { name: 'Play the demo' }).click()
    await expect(demo).toHaveAttribute('data-playing', 'true')
    await demo.getByRole('button', { name: 'Pause the demo' }).click()
    await expect(demo).toHaveAttribute('data-playing', 'false')
  } finally {
    await app.close()
  }
})

test('every step fits the smallest window without sideways scrolling, and Settings can play the intro again', async () => {
  const { app, win } = await launch()
  try {
    await heading(win, /Match ends/)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1024, 700))
    for (let i = 0; i < 6; i++) {
      expect(await win.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      await expect(win.locator('#onb-primary')).toBeInViewport()
      if (i < 5) await win.keyboard.press('Enter')
    }
    await win.getByRole('button', { name: 'Not now' }).click()
    await openSettings(win, 'App and data')
    await win.getByRole('button', { name: 'Play the intro again' }).click()
    await heading(win, /Match ends/)
  } finally {
    await app.close()
  }
})
