import { expect, test, type Page } from '@playwright/test'
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, toLobby } from './app'

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    const st = lstatSync(p)
    return st.isSymbolicLink() ? [] : st.isDirectory() ? walk(p) : [p]
  })
}
const isImage = (f: string): boolean => {
  let h: Buffer
  // Chromium keeps some of its own files locked on Windows while the app runs; those aren't ours to check.
  try { h = readFileSync(f).subarray(0, 4) } catch { return /\.(png|jpe?g|gif|bmp|webp)$/i.test(f) }
  return /\.(png|jpe?g|gif|bmp|webp)$/i.test(f) || (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) || (h[0] === 0x89 && h[1] === 0x50)
}

test('flex check is off by default and refuses to save anything', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_FLEX_TEST_KEY: '1' } })
  try {
    await toLobby(win)
    const res = await win.evaluate(() => window.readyup.flexSave('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', false))
    expect(res).toEqual({ ok: false, reason: 'off' })
  } finally {
    await app.close()
  }
  expect(existsSync(join(userData, 'flex-check'))).toBe(false)
})

async function snapAndKeep(win: Page): Promise<void> {
  await expect(win.getByTestId('flex-snap')).toBeEnabled()
  await win.waitForFunction(() => (document.querySelector('.flex-stage video') as HTMLVideoElement | null)?.videoWidth ?? 0 > 0)
  await win.keyboard.press('Enter')
  await expect(win.getByTestId('flex-shot')).toBeVisible({ timeout: 10_000 })
  await win.keyboard.press('Enter')
}

test('the ready check stops for a named shot just before the set, then carries on', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_FLEX_TEST_KEY: '1', READYUP_E2E_FLEX_SLOT: 'before', READYUP_E2E_TIME_SCALE: '600' } })
  try {
    await toLobby(win)
    await win.getByTestId('flex-open').click()
    await win.getByTestId('flex-enable').click()
    await expect(win.getByTestId('flex-phase')).toHaveText(/^Today: (Face|Bicep|Front|Side|Back|Legs) check$/)
    const ask = (await win.getByTestId('flex-phase').textContent())!.replace('Today: ', '')
    await win.getByRole('button', { name: 'LevelUp, go to home' }).click()

    await win.locator('#task').fill('Flashcards')
    await win.keyboard.press('Enter')
    await expect(win.getByText('Did you finish')).toBeVisible({ timeout: 20_000 })
    await win.keyboard.press('1')
    // Before the set: the specific shot, its cue and the two-minute clock.
    await expect(win.getByText('Flex check · before your set')).toBeVisible()
    await expect(win.getByTestId('flex-ask')).toHaveText(ask)
    await expect(win.getByTestId('flex-timer')).toBeVisible()
    await snapAndKeep(win)
    await expect(win.getByText(`${ask} saved. Encrypted on this PC.`)).toBeVisible()
    // …then straight on to the set (first run goes through camera setup).
    await expect(win.getByText("Let's set up your camera")).toBeVisible()
    await expect.poll(() => win.evaluate(() => window.readyup.flexList().then((r) => r.entries.map((e) => [e.late, e.shot])))).toEqual([[false, expect.any(String)]])
  } finally {
    await app.close()
  }
})

test('take it from the timeline (marked late), labelled with the shot; deleting all needs a typed phrase in Settings', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_FLEX_TEST_KEY: '1' } })
  try {
    await toLobby(win)
    await win.getByTestId('flex-open').click()
    await expect(win.getByText('Stays on this PC.')).toBeVisible()
    await win.getByTestId('flex-enable').click()
    await expect(win.getByTestId('flex-phase')).toHaveAttribute('data-phase', 'due')
    const ask = (await win.getByTestId('flex-phase').textContent())!.replace('Today: ', '')
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('flex-ask')).toHaveText(ask)
    await expect(win.getByTestId('flex-timer')).toHaveCount(0)
    await expect(win.getByTestId('flex-snap')).toBeEnabled()
    await win.waitForFunction(() => (document.querySelector('.flex-stage video') as HTMLVideoElement | null)?.videoWidth ?? 0 > 0)
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('flex-shot')).toBeVisible({ timeout: 10_000 })
    await win.keyboard.press('r')
    await expect(win.getByTestId('flex-shot')).toHaveCount(0)
    await win.getByTestId('flex-snap').click()
    await expect(win.getByTestId('flex-shot')).toBeVisible({ timeout: 10_000 })
    await win.keyboard.press('Enter')
    await expect(win.getByText(`${ask} saved, marked late. Encrypted on this PC.`)).toBeVisible()

    // The camera is off again once the view closes.
    await expect.poll(() => win.evaluate(() => document.querySelectorAll('video').length)).toBe(0)
    await expect(win.getByTestId('flex-phase')).toHaveAttribute('data-phase', 'done')
    await expect(win.getByTestId('flex-card')).toHaveCount(1)
    await expect(win.getByTestId('flex-card-shot')).toHaveText(ask)
    await expect(win.getByTestId('flex-card').locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)

    // On disk: only ciphertext, only in flex-check, nothing that looks like an image anywhere.
    const files = readdirSync(join(userData, 'flex-check')).sort()
    expect(files).toHaveLength(2)
    expect(files[1]).toBe('key.bin')
    expect(files[0]).toMatch(/^\d{13}-late-[a-z]+\.lufx$/)
    expect(walk(userData).filter(isImage)).toEqual([])

    // One a day.
    const again = await win.evaluate(async () => {
      const src = document.querySelector<HTMLImageElement>('[data-testid=flex-card] img')!.src
      return window.readyup.flexSave(src, false)
    })
    expect(again).toEqual({ ok: false, reason: 'done_today' })

    // Delete all is not on the timeline any more; main refuses it without the phrase.
    await expect(win.getByTestId('flex-delete-all')).toHaveCount(0)
    expect(await win.evaluate(() => window.readyup.flexDeleteAll('yes'))).toBe(false)
    await win.getByRole('button', { name: 'Flex check settings' }).click()
    await win.getByTestId('flex-delete-all').click()
    const confirm = win.getByTestId('flex-delete-all-confirm')
    await expect(confirm).toBeDisabled()
    await win.getByTestId('flex-delete-all-phrase').fill('delete')
    await expect(confirm).toBeDisabled()
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('flex-delete-all-phrase')).toBeVisible()
    // Only the photos go; the rest of LevelUp's files stay.
    writeFileSync(join(userData, 'nudge-state.json'), '{}')
    await win.getByTestId('flex-delete-all-phrase').fill('delete my photos')
    await win.keyboard.press('Enter')
    await expect(win.getByText('Every flex check photo is deleted.')).toBeVisible()
    await expect(win.getByTestId('flex-delete-all')).toHaveCount(0)
  } finally {
    await app.close()
  }
  expect(existsSync(join(userData, 'flex-check'))).toBe(false)
  expect(existsSync(join(userData, 'nudge-state.json'))).toBe(true)
})
