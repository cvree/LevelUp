/**
 * Match end from the sound (pure). cv (2026-12-18) picked listening for the end-of-match sound next to reading the
 * screen. Every game's victory and defeat stings differ, and patches change them, so LevelUp learns them instead of
 * shipping recordings: when the screen check sees a match end, the loudest new sound in the seconds around it is kept
 * as a "sound print" for that game. After two matches agree, the print alone can call a match end, which also covers
 * exclusive full screen, where the screen check sees black.
 *
 * Only band loudness is kept: 24 numbers ten times a second, no audio. A print is 2 seconds of that (480 numbers)
 * and can't be turned back into sound. Nothing is ever recorded, saved as audio or sent.
 */

/** Band loudness frames per second, and bands per frame. */
export const SOUND_HZ = 10
export const SOUND_BANDS = 24
/** A print covers this many frames (2 s). */
export const PRINT_FRAMES = 20
/** How similar (correlation) a sound must be to a print to count. */
export const PRINT_MATCH = 0.82
/** Prints that agree this many times can call a match end alone. */
export const PRINT_TRUSTED = 2
/** Quieter than this (mean dB) is silence: nothing to match or learn. */
const LOUD_FLOOR = -95

/** One frame: loudness in dB per band, low to high. */
export type SoundFrame = number[]

export interface SoundPrint {
  frames: SoundFrame[]
  /** Matches that taught it (screen-confirmed). */
  count: number
}

/**
 * Turns an analyser's spectrum (dB per FFT bin, as `AnalyserNode.getFloatFrequencyData` gives) into 24 bands spaced
 * evenly on a log scale from 80 Hz to 12 kHz.
 */
export function bandsFromSpectrum(db: ArrayLike<number>, sampleRate: number): SoundFrame {
  const bins = db.length
  const hzPerBin = sampleRate / 2 / bins
  const lo = Math.log(80)
  const hi = Math.log(12_000)
  const out: SoundFrame = []
  for (let b = 0; b < SOUND_BANDS; b++) {
    const f0 = Math.exp(lo + ((hi - lo) * b) / SOUND_BANDS)
    const f1 = Math.exp(lo + ((hi - lo) * (b + 1)) / SOUND_BANDS)
    const i0 = Math.min(bins - 1, Math.floor(f0 / hzPerBin))
    const i1 = Math.min(bins, Math.max(i0 + 1, Math.ceil(f1 / hzPerBin)))
    let sum = 0
    for (let i = i0; i < i1; i++) {
      const v = db[i] ?? -140
      sum += Number.isFinite(v) ? Math.max(-140, v) : -140
    }
    out.push(sum / (i1 - i0))
  }
  return out
}

const loudness = (f: SoundFrame): number => f.reduce((a, b) => a + b, 0) / Math.max(1, f.length)

/** Pearson correlation of two equal-length runs of frames (shape, not volume). */
export function printScore(a: readonly SoundFrame[], b: readonly SoundFrame[]): number {
  if (a.length !== b.length || a.length === 0) return 0
  const x = a.flat()
  const y = b.flat()
  if (x.length !== y.length) return 0
  const mx = x.reduce((s, v) => s + v, 0) / x.length
  const my = y.reduce((s, v) => s + v, 0) / y.length
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < x.length; i++) {
    const dx = x[i]! - mx
    const dy = y[i]! - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy)
}

/**
 * The sting in a stretch of recent frames: the 2-second window that gets loudest compared with the second before it.
 * Null when nothing stands out (silence, or steady noise).
 */
export function pickSting(frames: readonly SoundFrame[]): SoundFrame[] | null {
  let best = -1
  let bestRise = 3
  for (let s = SOUND_HZ; s + PRINT_FRAMES <= frames.length; s++) {
    const win = frames.slice(s, s + PRINT_FRAMES)
    const before = frames.slice(s - SOUND_HZ, s)
    const lw = win.reduce((a, f) => a + loudness(f), 0) / win.length
    const lb = before.reduce((a, f) => a + loudness(f), 0) / before.length
    if (lw > LOUD_FLOOR && lw - lb > bestRise) { bestRise = lw - lb; best = s }
  }
  return best < 0 ? null : frames.slice(best, best + PRINT_FRAMES).map((f) => [...f])
}

/**
 * Teaches a print with one more confirmed sting. A sting that doesn't look like the print starts a new one (a defeat
 * after a victory), so each game keeps up to four.
 */
export function learnPrint(prints: readonly SoundPrint[], sting: SoundFrame[]): SoundPrint[] {
  let bi = -1
  let bs = PRINT_MATCH
  prints.forEach((p, i) => {
    const s = printScore(p.frames, sting)
    if (s >= bs) { bs = s; bi = i }
  })
  if (bi < 0) return [...prints, { frames: sting, count: 1 }].slice(-4)
  return prints.map((p, i) => {
    if (i !== bi) return p
    const n = p.count
    // A running average, capped so a print keeps up with a patch.
    const w = 1 / Math.min(n + 1, 5)
    return { frames: p.frames.map((f, t) => f.map((v, k) => v * (1 - w) + (sting[t]?.[k] ?? v) * w)), count: n + 1 }
  })
}

/** Whether the last 2 seconds sound like a trusted print. */
export function soundsLikeEnd(recent: readonly SoundFrame[], prints: readonly SoundPrint[]): boolean {
  if (recent.length < PRINT_FRAMES) return false
  const win = recent.slice(-PRINT_FRAMES)
  if (win.reduce((a, f) => a + loudness(f), 0) / win.length <= LOUD_FLOOR) return false
  return prints.some((p) => p.count >= PRINT_TRUSTED && printScore(p.frames, win) >= PRINT_MATCH)
}
