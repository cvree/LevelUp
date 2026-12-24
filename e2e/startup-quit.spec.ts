import { expect, test, type ElectronApplication } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainEvents, toLobby } from './app'

const visible = (app: ElectronApplication): Promise<boolean> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())
const closeWindow = (app: ElectronApplication): Promise<void> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
const ready = (app: ElectronApplication): Promise<void> => expect.poll(async () => (await mainEvents(app)).some((e) => e.type === 'app.window_ready')).toBe(true)

/** A profile whose window was maximized when LevelUp last closed. */
function profile(): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'readyup-startup-')), 'userData')
  mkdirSync(dir, { recursive: true })
  rememberMaximized(dir)
  return dir
}
const rememberMaximized = (dir: string): void => writeFileSync(join(dir, 'window-state.json'), JSON.stringify({ x: 40, y: 40, width: 1200, height: 800, maximized: true }))

test('started at sign-in, LevelUp stays hidden, even if its window was maximized last time', async () => {
  const userData = profile()
  const first = await launch({ userData })
  await toLobby(first.win)
  await first.app.close()
  rememberMaximized(userData)
  const { app, win } = await launch({ args: ['--hidden'], userData })
  try {
    await ready(app)
    await expect(win.locator('.lobby')).toBeAttached()
    await win.waitForTimeout(500)
    expect(await visible(app)).toBe(false)
    // A second start at sign-in stays quiet too; opening LevelUp yourself brings it up.
    await app.evaluate(({ app: a }) => { a.emit('second-instance', {}, ['LevelUp.exe', '--hidden']) })
    expect(await visible(app)).toBe(false)
    await app.evaluate(({ app: a }) => { a.emit('second-instance', {}, ['LevelUp.exe']) })
    expect(await visible(app)).toBe(true)
  } finally {
    await app.close()
  }
})

test('until setup is done, LevelUp shows itself even when started hidden', async () => {
  const { app, win } = await launch({ args: ['--hidden'], userData: profile() })
  try {
    await ready(app)
    await expect(win.locator('.onboarding')).toBeVisible()
    await expect.poll(() => visible(app)).toBe(true)
  } finally {
    await app.close()
  }
})

test('with no game open, quitting asks first: Enter keeps LevelUp, holding Q for 2 seconds quits', async () => {
  const { app, win } = await launch()
  const closed = new Promise<void>((resolve) => app.on('close', () => resolve()))
  let quit = false
  try {
    await toLobby(win)
    await closeWindow(app)
    await expect(win.getByRole('heading', { name: 'Quit LevelUp?' })).toBeVisible()
    await expect(win.getByTestId('quit-keep')).toBeFocused()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('heading', { name: 'Quit LevelUp?' })).toHaveCount(0)
    expect(await visible(app)).toBe(true)
    // Asked while hidden: keeping LevelUp puts it back out of sight.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide())
    await closeWindow(app)
    await expect.poll(() => visible(app)).toBe(true)
    await expect(win.getByTestId('quit-keep')).toBeFocused()
    await win.keyboard.press('Enter')
    await expect.poll(() => visible(app)).toBe(false)
    await closeWindow(app)
    await expect(win.getByTestId('quit-keep')).toBeFocused()
    await win.keyboard.down('q')
    await expect(win.getByTestId('quit-hold')).toContainText('Quitting in')
    await closed
    quit = true
  } finally {
    if (!quit) await app.close()
  }
})
