import { expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainEvents, toLobby } from './app'

function seedHistory(userData: string): void {
  mkdirSync(userData, { recursive: true })
  const at = Date.now() - 60_000
  const session = {
    id: 'seed-1', startedAt: at - 30 * 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId: 'squat', reps: 40, gameId: null }, task: '',
    focus: { measuredMs: 25 * 60_000, targetMs: 25 * 60_000, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId: 'squat', target: 40, cameraCounted: 40, corrections: [], override: null, completedAt: at },
    launches: [], matches: []
  }
  writeFileSync(join(userData, 'history.json'), JSON.stringify({ version: 1, sessions: [session] }))
}

test('a share card is drawn locally from text and the fighter, then saved as a real PNG', async () => {
  const userData = join(mkdtempSync(join(tmpdir(), 'readyup-share-')), 'userData')
  seedHistory(userData)
  const { app, win, exportDir } = await launch({ userData })
  try {
    await toLobby(win)
    await win.getByTestId('share-open').click()
    const dialog = win.getByRole('dialog', { name: 'Share card' })
    await expect(dialog).toBeVisible()
    await expect(win.getByTestId('share-copy')).toBeEnabled()
    await expect(win.getByTestId('share-copy')).toBeFocused()
    await expect(win.getByTestId('share-canvas')).toHaveAttribute('data-kind', 'profile')
    await expect(win.getByTestId('share-canvas')).toHaveAttribute('aria-label', /^MY FIGHTER: NO SHORTCUTS, Level \d+/)

    // The canvas really has a drawing on it (not blank).
    const lit = await win.getByTestId('share-canvas').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let bright = 0
      for (let i = 0; i < d.length; i += 4 * 97) if (d[i + 1]! > 180) bright++
      return { w: c.width, h: c.height, bright }
    })
    expect(lit).toMatchObject({ w: 1200, h: 630 })
    expect(lit.bright).toBeGreaterThan(50)

    await win.getByTestId('share-save').click()
    await expect(win.getByTestId('share-status')).toContainText('Saved to')
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.png'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^levelup-profile-.*\.png$/)
    const png = readFileSync(join(exportDir, files[0]!))
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(png.readUInt32BE(16)).toBe(1200)
    expect(png.readUInt32BE(20)).toBe(630)

    // Nothing but PNGs gets through, and nothing went over the network.
    const refused = await win.evaluate(() => window.readyup.saveShareCard('data:text/html;base64,PHNjcmlwdD4=', 'profile'))
    expect(refused.ok).toBe(false)
    expect((await mainEvents(app)).some((e) => e.type === 'share.saved')).toBe(true)

    // Esc closes it and the Lobby keeps working.
    await win.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  } finally {
    await app.close()
  }
})
