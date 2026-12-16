import { expect, test } from '@playwright/test'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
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
  const { app, win, userData } = await launch({ env: { READYUP_E2E_FLEX_TEST_KEY: '1', READYUP_E2E_FLEX_OPEN: '1' } })
  try {
    await toLobby(win)
    await expect(win.getByTestId('flex-banner')).toHaveCount(0)
    const res = await win.evaluate(() => window.readyup.flexSave('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='))
    expect(res).toEqual({ ok: false, reason: 'off' })
  } finally {
    await app.close()
  }
  expect(existsSync(join(userData, 'flex-check'))).toBe(false)
})

test('turn on, snap, keep: one encrypted file in its own folder, shown in the timeline, deleted in one go', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_FLEX_TEST_KEY: '1', READYUP_E2E_FLEX_OPEN: '1' } })
  try {
    await toLobby(win)
    await win.getByTestId('flex-open').click()
    await expect(win.getByRole('heading', { name: 'Flex check' })).toBeVisible()
    await expect(win.getByText('Stays on this PC.')).toBeVisible()
    await win.getByTestId('flex-enable').click()

    await expect(win.getByTestId('flex-phase')).toHaveAttribute('data-phase', 'open')
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('flex-snap')).toBeEnabled()
    await win.waitForFunction(() => (document.querySelector('.flex-stage video') as HTMLVideoElement | null)?.videoWidth ?? 0 > 0)
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('flex-shot')).toBeVisible({ timeout: 10_000 })
    await win.keyboard.press('r')
    await expect(win.getByTestId('flex-shot')).toHaveCount(0)
    await win.getByTestId('flex-snap').click()
    await expect(win.getByTestId('flex-shot')).toBeVisible({ timeout: 10_000 })
    await win.keyboard.press('Enter')
    await expect(win.getByText('Saved. Encrypted on this PC.')).toBeVisible()

    // The camera is off again once the view closes.
    await expect.poll(() => win.evaluate(() => document.querySelectorAll('video').length)).toBe(0)
    await expect(win.getByTestId('flex-phase')).toHaveAttribute('data-phase', 'done')
    await expect(win.getByTestId('flex-card')).toHaveCount(1)
    await expect(win.getByTestId('flex-card').locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)

    // On disk: only ciphertext, only in flex-check, nothing that looks like an image anywhere.
    const files = readdirSync(join(userData, 'flex-check')).sort()
    expect(files).toHaveLength(2)
    expect(files[1]).toBe('key.bin')
    expect(files[0]).toMatch(/^\d{13}\.lufx$/)
    expect(walk(userData).filter(isImage)).toEqual([])

    // One a day, BeReal-style.
    const again = await win.evaluate(async () => {
      const src = document.querySelector<HTMLImageElement>('[data-testid=flex-card] img')!.src
      return window.readyup.flexSave(src)
    })
    expect(again).toEqual({ ok: false, reason: 'done_today' })

    await win.getByTestId('flex-delete-all').click()
    await win.getByTestId('flex-delete-all-confirm').click()
    await expect(win.getByText('Every flex check photo is deleted.')).toBeVisible()
    await expect(win.getByTestId('flex-card')).toHaveCount(0)
  } finally {
    await app.close()
  }
  expect(existsSync(join(userData, 'flex-check'))).toBe(false)
})
