/**
 * Match end from the screen (pure). cv (2026-12-18) picked reading the screen and listening for the end sound, so a
 * finished Overwatch 2 or Marvel Rivals match pulls you into your set with no hotkey.
 *
 * The main process grabs a tiny thumbnail of each display (about 256 px wide, held in memory only, never saved or
 * sent) every couple of seconds while one of these games runs. This file decides whether it shows an end-of-match
 * banner: a big, wide word (VICTORY in gold, DEFEAT in red) across the middle of the screen, in a band a few rows
 * tall, with little of that colour anywhere else. Two hits in a row count; one stray frame never does.
 */

export interface Frame {
  width: number
  height: number
  /** 4 bytes a pixel. Electron's bitmaps are BGRA on Windows. */
  data: Uint8Array | Uint8ClampedArray
  order: 'rgba' | 'bgra'
}

export type Banner = 'gold' | 'red'

export interface EndScreenRead {
  banner: Banner | null
  /** For logs and tuning: the share of the band's pixels in the banner colour, and the band's size. */
  density: number
  bandRows: number
  spread: number
}

/** The middle of the screen where both games put the result word. Fractions of width and height. */
const REGION = { x0: 0.18, x1: 0.82, y0: 0.22, y1: 0.62 }
/** A row is part of the word when this share of the region's width is in the banner colour. */
const ROW_HIT = 0.08
/** The word's band: between these shares of the region's height. */
const BAND_MIN = 0.06
const BAND_MAX = 0.45
/** The word spans at least this share of the region's width. */
const SPREAD_MIN = 0.32
/** Inside the band, at least this share of pixels is in the colour. */
const DENSITY_MIN = 0.12
/** Outside the band, at most this share (a full-screen red flash or gold tint is not a banner). */
const OUTSIDE_MAX = 0.06

function colourOf(r: number, g: number, b: number): Banner | null {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const v = max / 255
  const d = max - min
  if (max === 0 || d / max < 0.55) return null
  let h: number
  if (max === r) h = ((g - b) / d) * 60
  else if (max === g) h = ((b - r) / d) * 60 + 120
  else h = ((r - g) / d) * 60 + 240
  if (h < 0) h += 360
  if (h >= 33 && h <= 62 && v >= 0.62) return 'gold'
  if ((h <= 12 || h >= 345) && v >= 0.45) return 'red'
  return null
}

const NONE: EndScreenRead = { banner: null, density: 0, bandRows: 0, spread: 0 }

export function readEndScreen(f: Frame): EndScreenRead {
  const { width: w, height: h, data } = f
  if (w < 32 || h < 18 || data.length < w * h * 4) return NONE
  const rOff = f.order === 'rgba' ? 0 : 2
  const bOff = f.order === 'rgba' ? 2 : 0
  const x0 = Math.floor(w * REGION.x0)
  const x1 = Math.ceil(w * REGION.x1)
  const y0 = Math.floor(h * REGION.y0)
  const y1 = Math.ceil(h * REGION.y1)
  const rw = x1 - x0
  const rh = y1 - y0
  // Per colour: hits per region row, hits per region column (filled once the band is known), and hits outside.
  const rows: Record<Banner, number[]> = { gold: new Array<number>(rh).fill(0), red: new Array<number>(rh).fill(0) }
  const total: Record<Banner, number> = { gold: 0, red: 0 }
  const cls = new Int8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const c = colourOf(data[i + rOff] ?? 0, data[i + 1] ?? 0, data[i + bOff] ?? 0)
      if (!c) continue
      cls[y * w + x] = c === 'gold' ? 1 : 2
      total[c]++
      if (x >= x0 && x < x1 && y >= y0 && y < y1) rows[c][y - y0]!++
    }
  }
  let best: EndScreenRead = NONE
  for (const c of ['gold', 'red'] as const) {
    // The longest run of word rows, allowing one-row gaps (letters have holes).
    let bestStart = -1
    let bestLen = 0
    let start = -1
    let gap = 0
    for (let r = 0; r <= rh; r++) {
      const hit = r < rh && rows[c][r]! >= rw * ROW_HIT
      if (hit) {
        if (start < 0) start = r
        gap = 0
      } else if (start >= 0 && ++gap > 1) {
        const len = r - gap + 1 - start
        if (len > bestLen) { bestLen = len; bestStart = start }
        start = -1
        gap = 0
      }
    }
    if (bestLen < rh * BAND_MIN || bestLen > rh * BAND_MAX) continue
    const code = c === 'gold' ? 1 : 2
    let inBand = 0
    let cols = 0
    for (let x = x0; x < x1; x++) {
      let any = false
      for (let r = bestStart; r < bestStart + bestLen; r++) {
        if (cls[(y0 + r) * w + x] === code) { inBand++; any = true }
      }
      if (any) cols++
    }
    const density = inBand / (rw * bestLen)
    const spread = cols / rw
    const outside = (total[c] - inBand) / (w * h - rw * bestLen)
    if (density >= DENSITY_MIN && spread >= SPREAD_MIN && outside <= OUTSIDE_MAX && density > best.density) {
      best = { banner: c, density, bandRows: bestLen, spread }
    }
  }
  return best
}

/** Two hits in a row (about three seconds apart at most) make a match end. */
export const END_STREAK = 2
/** After a match end (from the screen, the sound, or your hotkey), the next one can't count for this long. */
export const END_REARM_MS = 2 * 60_000
/** "Still in a match" keeps the screen check quiet for this long. */
export const END_QUIET_MS = 4 * 60_000

export interface EndWatch {
  streak: number
  lastEndAt: number | null
  quietUntil: number | null
}

export const newEndWatch = (): EndWatch => ({ streak: 0, lastEndAt: null, quietUntil: null })

/** Feeds one look at the screen. `ended` is true once, when a match end should count. */
export function endWatchStep(s: EndWatch, hit: boolean, now: number, rearmMs = END_REARM_MS): { s: EndWatch; ended: boolean } {
  const streak = hit ? s.streak + 1 : 0
  const armed = (s.lastEndAt === null || now - s.lastEndAt >= rearmMs) && (s.quietUntil === null || now >= s.quietUntil)
  if (streak >= END_STREAK && armed) return { s: { ...s, streak: 0, lastEndAt: now }, ended: true }
  return { s: { ...s, streak }, ended: false }
}

/** A trusted end-of-match sound: counts when the watch is armed, like a screen end. */
export function endWatchSound(s: EndWatch, now: number, rearmMs = END_REARM_MS): { s: EndWatch; ended: boolean } {
  const armed = (s.lastEndAt === null || now - s.lastEndAt >= rearmMs) && (s.quietUntil === null || now >= s.quietUntil)
  return armed ? { s: { ...s, streak: 0, lastEndAt: now }, ended: true } : { s, ended: false }
}

/** A match end that came from somewhere else (hotkey, sound): the screen check doesn't count it again. */
export const endWatchNoted = (s: EndWatch, now: number): EndWatch => ({ ...s, streak: 0, lastEndAt: now })

/** You said you're still in a match: stay quiet for a while. */
export const endWatchQuiet = (s: EndWatch, now: number): EndWatch => ({ ...s, streak: 0, quietUntil: now + END_QUIET_MS })
