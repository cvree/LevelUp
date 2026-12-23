import { describe, expect, it } from 'vitest'
import { syntheticSound } from '@readyup/sim'
import { PRINT_FRAMES, SOUND_BANDS, bandsFromSpectrum, learnPrint, loudnessDrop, pickSting, printScore, quietCue, soundsLikeEnd, type SoundPrint } from '../src/match-sound'
import fixtures from './fixtures-ow2-loudness.json'

const noise = (n: number, seed = 1): number[][] => syntheticSound('noise', n, seed)
const sting = (kind: 'victory' | 'defeat', seed = 2, gain = 0): number[][] => syntheticSound(kind, PRINT_FRAMES, seed, gain)

describe('bandsFromSpectrum', () => {
  it('gives 24 bands, louder where the spectrum is louder', () => {
    const db = new Float32Array(1024).fill(-100)
    // 1 kHz at 48 kHz / 2048-point FFT: bin ~43.
    for (let i = 40; i < 46; i++) db[i] = -20
    const f = bandsFromSpectrum(db, 48_000)
    expect(f).toHaveLength(24)
    const loudest = f.indexOf(Math.max(...f))
    expect(loudest).toBeGreaterThan(8)
    expect(loudest).toBeLessThan(14)
    expect(bandsFromSpectrum(new Float32Array(1024).fill(-Infinity), 48_000).every((v) => v === -140)).toBe(true)
  })
})

describe('sound prints', () => {
  it('picks the sting out of the seconds around a match end', () => {
    const buf = [...noise(40), ...sting('victory'), ...noise(20, 9)]
    const s = pickSting(buf)
    expect(s).not.toBeNull()
    expect(printScore(s!, sting('victory'))).toBeGreaterThan(0.9)
    expect(pickSting(noise(80))).toBeNull()
  })
  it('two matches teach a trusted print; victory and defeat get prints of their own', () => {
    let prints: SoundPrint[] = learnPrint([], sting('victory', 2))
    expect(prints).toHaveLength(1)
    expect(soundsLikeEnd([...noise(10), ...sting('victory', 7)], prints)).toBe(false)
    prints = learnPrint(prints, sting('victory', 3))
    expect(prints[0]!.count).toBe(2)
    prints = learnPrint(prints, sting('defeat', 4))
    expect(prints).toHaveLength(2)
    expect(soundsLikeEnd([...noise(10), ...sting('victory', 11)], prints)).toBe(true)
    // Quieter speakers: same shape, still matches.
    expect(soundsLikeEnd([...noise(10), ...sting('victory', 12, -12)], prints)).toBe(true)
    // The defeat print isn't trusted yet.
    expect(soundsLikeEnd([...noise(10), ...sting('defeat', 13)], prints)).toBe(false)
  })
  it('gameplay noise and gunfire never match', () => {
    const prints = learnPrint(learnPrint([], sting('victory', 2)), sting('victory', 3))
    for (let seed = 1; seed < 15; seed++) {
      expect(soundsLikeEnd(noise(30, seed), prints)).toBe(false)
      expect(soundsLikeEnd(syntheticSound('gunfire', 30, seed), prints)).toBe(false)
    }
    expect(soundsLikeEnd(noise(5), prints)).toBe(false)
  })
  it('keeps at most four prints per game', () => {
    let p: SoundPrint[] = []
    for (let i = 0; i < 6; i++) p = learnPrint(p, syntheticSound(i % 2 ? 'gunfire' : 'noise', PRINT_FRAMES, 100 + i))
    expect(p.length).toBeLessThanOrEqual(4)
  })
})

describe('the "game went quiet" cue (real Overwatch 2 clips)', () => {
  // Mean band loudness, 10 a second, from three of cv's real victories (numbers only, no audio).
  const clips = fixtures as Record<string, { wordAt: number; loudness: number[] }>
  const at = (i: number): number => (2048 + i * 4410) / 44100

  it('fires shortly before the VICTORY! word in every clip, in time for the screen check to look closely', () => {
    for (const [name, c] of Object.entries(clips)) {
      const frames = c.loudness.map((v) => new Array<number>(SOUND_BANDS).fill(v))
      const fired: number[] = []
      for (let i = 1; i <= frames.length; i++) if (quietCue(frames.slice(0, i))) fired.push(at(i - 1))
      const first = fired.find((t) => t > c.wordAt - 4)
      expect(first, name).toBeDefined()
      expect(c.wordAt - first!, name).toBeGreaterThan(0.5)
      expect(c.wordAt - first!, name).toBeLessThan(3.5)
    }
  })

  it('is quiet over silence and steady noise', () => {
    expect(quietCue(new Array(40).fill(0).map(() => new Array<number>(SOUND_BANDS).fill(-120)))).toBe(false)
    expect(quietCue(new Array(40).fill(0).map(() => new Array<number>(SOUND_BANDS).fill(-50)))).toBe(false)
    expect(loudnessDrop([])).toBe(0)
  })
})
