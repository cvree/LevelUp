import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CUES } from '../src/shared/sounds'
import { launch, openSettings, toLobby } from './app'

type W = { __readyup: {
  played: Array<{ cue: string; own: boolean }>
  renderCue(cue: string): Promise<AudioBuffer>
  engine: { updateSim(p: object): void; setSource(s: string): Promise<void> }
  store: { setState(p: object): void }
  controller: { updateSettings(p: object): Promise<unknown>; setupPassed(): Promise<void>; startCoachSet(): Promise<void> }
} }
const played = (win: Page): Promise<string[]> => win.evaluate(() => (window as unknown as W).__readyup.played.map((p) => p.cue + (p.own ? '*' : '')))

/** A short real WAV: 0.2 s of a 440 Hz tone. */
function wav(): Buffer {
  const n = 4410
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(20000 * Math.sin((i * 440 * 2 * Math.PI) / 22050)), 44 + i * 2)
  return b
}

test('a set sounds like a set: the alarm, start, every rep, five clean in a row, done; switched off it is silent', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.evaluate(async () => {
      const { controller, store } = (window as unknown as W).__readyup
      await controller.updateSettings({ lastSetupOkAt: Date.now(), voice: false, routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 7, gameId: null } })
      // The coach may still be answering the settings change, which puts the lobby back: ask again until the alarm rang.
      for (let i = 0; i < 20 && !(window as unknown as W).__readyup.played.some((p) => p.cue === 'alarm'); i++) {
        store.setState({ screen: 'alarm' })
        await new Promise((r) => setTimeout(r, 500))
      }
    })
    expect(await played(win)).toContain('alarm')
    await win.evaluate(async () => {
      const { controller, engine } = (window as unknown as W).__readyup
      await controller.startCoachSet()
      engine.updateSim({ presetId: 'full_normal' })
      await engine.setSource('sim')
    })
    await expect(win.getByTestId('set-done')).toBeVisible({ timeout: 40_000 })
    await expect.poll(() => played(win)).toContain('done')
    const all = (await played(win)).filter((c) => !['tap', 'swoosh'].includes(c))
    const set = all.slice(0, all.indexOf('done') + 1)
    // The rise starts with one rep to go, right beside the sixth rep's own sound.
    expect(set.filter((c) => !['depth', 'buildup'].includes(c))).toEqual(['alarm', 'start', 'locked', 'rep', 'rep', 'rep', 'rep', 'streak', 'rep', 'rep', 'done'])
    // One click at the bottom of every rep, and one rise, after six reps and before the seventh.
    expect(set.filter((c) => c === 'depth')).toHaveLength(7)
    expect(set.filter((c) => c === 'buildup')).toHaveLength(1)
    expect(set.lastIndexOf('depth')).toBeGreaterThan(set.indexOf('buildup'))

    await win.keyboard.press('Escape')
    await openSettings(win, 'App and data')
    await win.getByTestId('sfx-on').click()
    await expect(win.getByTestId('sfx-on')).not.toBeChecked()
    await win.waitForTimeout(300)
    const before = (await played(win)).length
    await win.getByRole('button', { name: 'History', exact: true }).click()
    await win.waitForTimeout(300)
    expect((await played(win)).length).toBe(before)
  } finally {
    await app.close()
  }
})

test("LevelUp's own sounds are all there: audible, clean at the end, never clipped to a square", async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    const cues = [...CUES]
    for (const cue of cues) {
      const m = await win.evaluate(async (c) => {
        const d = (await (window as unknown as W).__readyup.renderCue(c)).getChannelData(0)
        let peak = 0
        for (const v of d) peak = Math.max(peak, Math.abs(v))
        return { peak, tail: Math.max(...d.slice(-200).map(Math.abs)) / peak, finite: d.every(Number.isFinite) }
      }, cue)
      expect(m.finite, cue).toBe(true)
      expect(m.peak, cue).toBeGreaterThan(0.1)
      expect(m.tail, cue).toBeLessThan(0.05)
    }
  } finally {
    await app.close()
  }
})

test('your own sound: picked on the sound board, kept after a restart, and put back; a broken one is refused', async () => {
  const d = mkdtempSync(join(tmpdir(), 'levelup-sound-'))
  const file = join(d, 'My ding.wav')
  writeFileSync(file, wav())
  const env = { READYUP_E2E_SOUND_FILE: file }
  const first = await launch({ env })
  await toLobby(first.win)
  await openSettings(first.win, 'App and data')
  await first.win.getByText('Sound board').click()
  await first.win.getByRole('button', { name: 'Use my own sound: Counted rep' }).click()
  await expect(first.win.getByTestId('soundboard')).toContainText('My ding')
  await expect.poll(() => played(first.win)).toContain('rep*')
  // A sound by its first bytes that no decoder can play: it says so and keeps LevelUp's own.
  writeFileSync(file, Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(64)]))
  await first.win.getByRole('button', { name: 'Use my own sound: Set done' }).click()
  await expect(first.win.getByTestId('soundboard')).toContainText("LevelUp can't play that file")
  await expect(first.win.getByRole('button', { name: 'Use my own sound: Set done' })).toBeVisible()
  await first.win.getByTestId('soundboard').scrollIntoViewIfNeeded()
  await first.win.screenshot({ path: 'test-results/soundboard.png' })
  await first.app.close()

  const { app, win } = await launch({ env, userData: first.userData })
  try {
    await toLobby(win)
    await openSettings(win, 'App and data')
    await win.getByText('Sound board').click()
    await expect(win.getByTestId('soundboard')).toContainText('My ding')
    await win.getByTestId('cue-rep').click()
    await expect.poll(() => played(win)).toContain('rep*')
    // A second sound for the same moment takes turns with the first.
    writeFileSync(file, wav())
    await win.getByRole('button', { name: 'Add another sound: Counted rep' }).click()
    await expect(win.getByTestId('soundboard')).toContainText('My ding, My ding')
    await win.getByRole('button', { name: "Put back LevelUp's sound: Counted rep" }).click()
    await expect(win.getByTestId('soundboard')).not.toContainText('My ding')
  } finally {
    await app.close()
  }
})
