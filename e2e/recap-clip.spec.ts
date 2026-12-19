import { expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blockedRequests, launch, mainEvents, toLobby } from './app'

const DAY = 86_400_000

/** A week of push-ups on top of an older week, so the fighter has something to glow up from. */
function seedWeek(userData: string): void {
  mkdirSync(userData, { recursive: true })
  const now = Date.now() - 60_000
  const session = (i: number, at: number, reps: number): Record<string, unknown> => ({
    id: `seed-${i}`, startedAt: at - 30 * 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId: 'push_up', reps, gameId: null }, task: '',
    focus: { measuredMs: 25 * 60_000, targetMs: 25 * 60_000, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId: 'push_up', target: reps, cameraCounted: reps, corrections: [], override: null, completedAt: at },
    launches: [], matches: i === 0 ? [{ at, result: 'win' }, { at, result: 'loss' }] : []
  })
  const sessions = [session(9, now - 20 * DAY, 40), ...[0, 1, 2, 3, 4].map((d) => session(d, now - d * DAY, 30 + d * 5))]
  writeFileSync(join(userData, 'history.json'), JSON.stringify({ version: 1, sessions }))
}

test('a weekly recap clip is drawn locally, recorded with sound and saved as a real video', async () => {
  test.setTimeout(90_000)
  const userData = join(mkdtempSync(join(tmpdir(), 'readyup-recap-')), 'userData')
  seedWeek(userData)
  const { app, win, exportDir } = await launch({ userData })
  try {
    await toLobby(win)
    await win.locator('body').click({ position: { x: 5, y: 5 } })
    await win.keyboard.press('r')
    const dialog = win.getByRole('dialog', { name: 'Weekly recap' })
    await expect(dialog).toBeVisible()
    await expect(win.getByTestId('recap-make')).toBeEnabled()
    await expect(win.getByTestId('recap-make')).toBeFocused()
    await expect(win.getByTestId('recap-canvas')).toHaveAttribute('aria-label', /^Week \d+ recap: 200 camera-counted reps/)
    await expect(win.getByTestId('recap-caption-text')).toContainText('200 camera-counted reps')

    // A vertical 1080×1920 frame with real paint on it.
    const lit = await win.getByTestId('recap-canvas').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let bright = 0
      for (let i = 0; i < d.length; i += 4 * 211) if (d[i + 1]! > 180) bright++
      return { w: c.width, h: c.height, bright }
    })
    expect(lit).toMatchObject({ w: 1080, h: 1920 })
    expect(lit.bright).toBeGreaterThan(50)

    // Enter records it: ten seconds in real time, then the finished video replaces the preview.
    await win.keyboard.press('Enter')
    await expect(win.getByRole('progressbar', { name: 'Recording' })).toBeVisible()
    await expect(win.getByTestId('recap-video')).toBeVisible({ timeout: 30_000 })
    await expect(win.getByTestId('recap-save')).toBeFocused()
    const duration = await win.getByTestId('recap-video').evaluate(async (v: HTMLVideoElement) => {
      if (v.readyState < 1) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }))
      return { w: v.videoWidth, h: v.videoHeight }
    })
    expect(duration).toEqual({ w: 1080, h: 1920 })

    await win.keyboard.press('Enter')
    await expect(win.getByTestId('recap-status')).toContainText('Saved to')
    const files = readdirSync(exportDir).filter((f) => /\.(mp4|webm)$/.test(f))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^levelup-week-\d+-recap-\d{4}-\d{2}-\d{2}\.(mp4|webm)$/)
    const clip = readFileSync(join(exportDir, files[0]!))
    expect(clip.length).toBeGreaterThan(20_000)
    const isMp4 = clip.toString('latin1', 4, 8) === 'ftyp'
    const isWebm = [...clip.subarray(0, 4)].join(',') === [0x1a, 0x45, 0xdf, 0xa3].join(',')
    expect(isMp4 || isWebm).toBe(true)
    expect(files[0]!.endsWith(isMp4 ? '.mp4' : '.webm')).toBe(true)
    await expect(win.getByTestId('recap-reveal')).toBeVisible()

    // Caption copies; only real video bytes get through main; nothing left the PC.
    await win.getByTestId('recap-caption').click()
    await expect(win.getByTestId('recap-status')).toContainText('Caption copied')
    const refused = await win.evaluate(() => window.readyup.saveRecapClip(new TextEncoder().encode('<script>'.repeat(500)), 51))
    expect(refused.ok).toBe(false)
    const events = await mainEvents(app)
    expect(events.some((e) => e.type === 'recap.saved')).toBe(true)
    expect(events.some((e) => e.type === 'recap.made')).toBe(true)
    expect(await blockedRequests(app)).toEqual([])

    await win.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  } finally {
    await app.close()
  }
})
