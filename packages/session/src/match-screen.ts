/**
 * Match end from the screen (pure). cv (2026-12-18) picked reading the screen and listening for the end sound, so a
 * finished Overwatch 2 or Marvel Rivals match pulls you into your set with no hotkey.
 *
 * The main process grabs a small thumbnail of each display (384 px wide, held in memory only, never saved or sent)
 * every second while one of these games runs. This file decides whether it shows an end-of-match banner: a big word
 * (VICTORY in gold, DEFEAT in red) across the middle of the screen that reads as letters, not as a wall, a bar or a
 * flash. Two reads within a few seconds count; one stray frame never does, and nothing counts in the first three
 * minutes of a game or a match.
 *
 * v2 (2026-12-21, cv: "currently the system is really inaccurate"): the first version only measured a coloured band,
 * so pale or orange-lit gold, smaller words and the zoom-in animation were missed, and needed two frames in a row.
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
  /** For logs and tuning: the share of the word's box in the banner colour, the word's height in rows, its width as a
   *  share of the middle region, how many letter strokes a row crosses, and where it sits (share of screen height). */
  density: number
  bandRows: number
  spread: number
  strokes: number
  y: number
  contrast: number
}

/** The middle of the screen where both games put the result word. Fractions of width and height. */
const REGION = { x0: 0.12, x1: 0.88, y0: 0.15, y1: 0.7 }
/** A row can be part of the word when this share of the region's width is in the banner colour. */
const ROW_HIT = 0.03
/**
 * The word's height: at least this share of the screen's height, and at most this share of the region's. The real
 * result word stands 11-13% of the screen (cv's OW2 clips, 2026-12-23, and real Overwatch 1 end screens); small
 * centred text after the match, like a gold "NEXT MATCH: 10" at 3%, is not it.
 */
const WORD_H_MIN = 0.05
const BAND_MAX = 0.45
/** The word is at least this share of the region wide, and this many times wider than it is tall. */
const SPREAD_MIN = 0.14
const ASPECT_MIN = 2.2
const ASPECT_MAX = 16
/** The word is centred: its middle is this close to the screen's middle (share of the region's width). */
const CENTRE_MAX = 0.08
/** Letters, not a solid block or a few specks: this share of the word's box is in the colour. */
const DENSITY_MIN = 0.15
const DENSITY_MAX = 0.85
/** A row through letters crosses at least this many strokes (median over the word's rows). A bar or a wall crosses 1. */
const STROKES_MIN = 4
/**
 * Letters stand up: at least this many upright (or italic) stems run most of the word's height. A row of health bars,
 * however busy, has none.
 */
const STEMS_MIN = 3
const STEM_SHARE = 0.6
/** Italic slants tried when looking for stems, in columns per row. */
const SHEARS = [0, 0.15, 0.3]
/** The result word sits around the middle of the screen, never up with the objective text or down by the abilities. */
const WORD_Y = { min: 0.25, max: 0.62 }
/** Most of the word's rows carry ink: a row of scattered health bars at different heights doesn't. */
const ROW_FILL_MIN = 0.6
/**
 * A gold word is lit: its letters are clearly brighter than the gaps between them (luma, 0-255). Sunlit wood or an
 * orange floor can have the colour and even the stems, but not the contrast (cv's own room read 42).
 */
const CONTRAST_MIN = 50
/**
 * A red word is lit too. Red is a dark colour by luma (a pure red letter is darker than a pale sky), so red is measured
 * by its brightest channel: real DEFEAT screens read 128-160 brighter than their gaps. Red trees and walls in sunlight
 * are not much brighter than what lies between them (cv's Kings Row clip read 19 right after the match).
 */
const RED_CONTRAST_MIN = 30
/** For a glowing red word, ink is red at least this bright, as a share of its brightest red. */
const GLOW_CUT = 0.8
/**
 * Gold is held to a higher bar: gunfire sparks and ability effects near the crosshair are gold too. In cv's real
 * clips (2026-12-23) sparks read at 19-28% ink and 5-6 strokes; the real VICTORY! word at 32-48% ink and 10-12 strokes.
 */
const GOLD_DENSITY_MIN = 0.3
const GOLD_STROKES_MIN = 6
/** Everywhere outside the word, at most this share is in the colour (a full-screen red flash or gold tint is not a banner). */
const OUTSIDE_MAX = 0.1

/**
 * Gold covers pale yellow to orange-gold (game titles are lit with a gradient and a glow); red is a strong red.
 * Saturation is relaxed for very bright gold, which washes towards white at the top of the letters.
 */
function colourOf(r: number, g: number, b: number): Banner | null {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === 0) return null
  const v = max / 255
  const d = max - min
  const sat = d / max
  if (sat < 0.25) return null
  let h: number
  if (max === r) h = ((g - b) / d) * 60
  else if (max === g) h = ((b - r) / d) * 60 + 120
  else h = ((r - g) / d) * 60 + 240
  if (h < 0) h += 360
  if (h >= 24 && h <= 64 && v >= 0.6 && (sat >= 0.4 || (v >= 0.85 && h >= 34 && h <= 60))) return 'gold'
  if ((h <= 14 || h >= 338) && sat >= 0.5 && v >= 0.35) return 'red'
  return null
}

const NONE: EndScreenRead = { banner: null, density: 0, bandRows: 0, spread: 0, strokes: 0, y: 0, contrast: 0 }

const median = (xs: number[]): number => {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

/** Runs of true, allowing gaps of up to `gap` falses inside a run. [start, endExclusive). */
function runs(on: (i: number) => boolean, n: number, gap: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let start = -1
  let last = -1
  for (let i = 0; i < n; i++) {
    if (!on(i)) continue
    if (start >= 0 && i - last - 1 > gap) { out.push([start, last + 1]); start = -1 }
    if (start < 0) start = i
    last = i
  }
  if (start >= 0) out.push([start, last + 1])
  return out
}

/**
 * Reads one frame. For each banner colour it looks for a horizontal band of rows in the middle of the screen, finds
 * the word inside it, and checks that it looks like a word: wide, centred, letters with strokes and holes, ink on most
 * of its rows, and not much of that colour anywhere else.
 */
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
  let bestScore = 0
  const valueAt = (x: number, y: number): number => {
    const i = (y * w + x) * 4
    return Math.max(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)
  }
  for (const c of ['gold', 'red'] as const) {
    const code = c === 'gold' ? 1 : 2
    const minHits = Math.max(2, rw * ROW_HIT)
    for (const [b0, b1] of runs((r) => rows[c][r]! >= minHits, rh, 1)) {
      const len = b1 - b0
      if (len < Math.max(3, h * WORD_H_MIN) || len > rh * BAND_MAX) continue
      const plain = (x: number, r: number): boolean => cls[(y0 + r) * w + x] === code
      let read = judge(c, b0, b1, plain)
      if (!read && c === 'red') {
        // A glowing red word: at this size the glow fills the thin gaps between heavy letters (a real 1080p DEFEAT read
        // as one red slab, 85% ink and 2 strokes). Its letters are much brighter than its glow, so read again with only
        // the bright part of the red as ink.
        const vs: number[] = []
        for (let r = b0; r < b1; r++) for (let x = x0; x < x1; x++) if (plain(x, r)) vs.push(valueAt(x, y0 + r))
        const bright = median(vs.sort((a, b) => a - b).slice(Math.floor(vs.length * 0.8))) * GLOW_CUT
        const lit = (x: number, r: number): boolean => plain(x, r) && valueAt(x, y0 + r) >= bright
        // The glow also spills above and below the letters, so find the word's rows again from the bright part alone.
        const litRows = (r: number): number => { let n = 0; for (let x = x0; x < x1; x++) if (lit(x, b0 + r)) n++; return n }
        for (const [c0, c1] of runs((r) => litRows(r) >= minHits, len, 1)) {
          if (c1 - c0 < Math.max(3, h * WORD_H_MIN)) continue
          const again = judge(c, b0 + c0, b0 + c1, lit)
          if (again && (!read || again.score > read.score)) read = again
        }
      }
      if (read && read.score > bestScore) {
        bestScore = read.score
        best = read.read
      }
    }
  }
  return best

  /** Checks the band [b0, b1) as a word, with `at` saying which pixels are ink. */
  function judge(c: Banner, b0: number, b1: number, at: (x: number, r: number) => boolean): { read: EndScreenRead; score: number } | null {
    const len = b1 - b0
    // The word's extent: columns with ink, joined across gaps narrower than a letter is tall.
    const colHits = new Array<number>(rw).fill(0)
    for (let x = 0; x < rw; x++) for (let r = b0; r < b1; r++) if (at(x0 + x, r)) colHits[x]!++
    const colMin = Math.max(1, len * 0.15)
    const clusters = runs((x) => colHits[x]! >= colMin, rw, Math.max(1, Math.round(len * 1.0)))
    if (clusters.length === 0) return null
    const [L, R] = clusters.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a))
    const wordW = R - L
    const spread = wordW / rw
    const aspect = wordW / len
    const centre = Math.abs((L + R) / 2 - rw / 2) / rw
    if (spread < SPREAD_MIN || aspect < ASPECT_MIN || aspect > ASPECT_MAX || centre > CENTRE_MAX) return null
    const y = (y0 + (b0 + b1) / 2) / h
    if (y < WORD_Y.min || y > WORD_Y.max) return null
    let inBox = 0
    let inkLuma = 0
    let gapLuma = 0
    const rowInk: number[] = []
    const rowStrokes: number[] = []
    for (let r = b0; r < b1; r++) {
      let ink = 0
      let strokes = 0
      let prev = false
      for (let x = x0 + L; x < x0 + R; x++) {
        const on = at(x, r)
        const i = ((y0 + r) * w + x) * 4
        const luma = c === 'red' ? valueAt(x, y0 + r) : 0.299 * (data[i + rOff] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + bOff] ?? 0)
        if (on) { ink++; inkLuma += luma; if (!prev) strokes++ } else gapLuma += luma
        prev = on
      }
      inBox += ink
      rowInk.push(ink)
      rowStrokes.push(strokes)
    }
    // Stems: columns (followed along each slant) with ink over most of the word's height.
    let stems = 0
    for (const shear of SHEARS) {
      let n = 0
      let inStem = false
      for (let x = L - Math.ceil(len * shear); x < R; x++) {
        let run = 0
        let longest = 0
        for (let r = b0; r < b1; r++) {
          const xx = x0 + x + Math.round((b1 - 1 - r) * shear)
          if (xx >= x0 + L && xx < x0 + R && at(xx, r)) { run++; if (run > longest) longest = run } else run = 0
        }
        const stem = longest >= len * STEM_SHARE
        if (stem && !inStem) n++
        inStem = stem
      }
      stems = Math.max(stems, n)
    }
    if (stems < STEMS_MIN) return null
    const density = inBox / (wordW * len)
    const contrast = inkLuma / Math.max(1, inBox) - gapLuma / Math.max(1, wordW * len - inBox)
    const strokes = median(rowStrokes)
    const peak = Math.max(...rowInk)
    const rowFill = rowInk.filter((n) => n >= peak * 0.25).length / len
    const outside = (total[c] - inBox) / Math.max(1, w * h - wordW * len)
    if (density < DENSITY_MIN || density > DENSITY_MAX || strokes < STROKES_MIN || rowFill < ROW_FILL_MIN || outside > OUTSIDE_MAX) return null
    if (c === 'gold' && (contrast < CONTRAST_MIN || density < GOLD_DENSITY_MIN || strokes < GOLD_STROKES_MIN)) return null
    if (c === 'red' && contrast < RED_CONTRAST_MIN) return null
    return { read: { banner: c, density, bandRows: len, spread, strokes, y, contrast }, score: spread * rowFill * Math.min(1, strokes / 8) }
  }
}

/** Two reads of the same banner within a few seconds make a match end; one stray frame never does. */
export const END_HITS = 2
/** How far back those reads can be: the word stays up for a few seconds while it animates. */
export const END_WINDOW_MS = 5_000
/** Two reads agree only when the word sits at about the same height (share of the screen). */
export const END_Y_DRIFT = 0.05
/**
 * After a match end (from the screen, the sound, or your hotkey), or after the game opens, the next end can't count
 * for this long. No Overwatch 2 or Marvel Rivals match is shorter, so nothing mid-match can look like an end.
 */
export const END_REARM_MS = 3 * 60_000
/** "Still in a match" keeps the screen check quiet for this long. */
export const END_QUIET_MS = 4 * 60_000

export interface EndWatch {
  /** The last few reads that saw a banner (misses are dropped; they only age the window). */
  hits: Array<{ at: number; banner: Banner; y?: number }>
  lastEndAt: number | null
  quietUntil: number | null
  /**
   * The screen has shown no banner since the last end. The same end screen left up (a slow scoreboard, an alt-tab)
   * never counts twice, however long it stays.
   */
  clear: boolean
}

export const newEndWatch = (): EndWatch => ({ hits: [], lastEndAt: null, quietUntil: null, clear: true })

const armed = (s: EndWatch, now: number, rearmMs: number): boolean =>
  (s.lastEndAt === null || now - s.lastEndAt >= rearmMs) && (s.quietUntil === null || now >= s.quietUntil)

/**
 * Feeds one look at the screen. `ended` is true once, when a match end should count, with the banner most of those
 * reads saw. A read that disagrees (one gold frame among red ones) never decides the result on its own.
 */
export function endWatchStep(s: EndWatch, banner: Banner | null, now: number, rearmMs = END_REARM_MS, y?: number): { s: EndWatch; ended: boolean; banner: Banner | null } {
  if (!banner) return { s: { ...s, clear: true, hits: s.hits.filter((h) => now - h.at < END_WINDOW_MS) }, ended: false, banner: null }
  if (!s.clear) return { s, ended: false, banner: null }
  const hits = [...s.hits.filter((h) => now - h.at < END_WINDOW_MS), { at: now, banner, y }].slice(-6)
  // The result word holds still; sparks and effects jump around. Only hits at about the same height agree.
  const agree = hits.filter((h) => y === undefined || h.y === undefined || Math.abs(h.y - y) <= END_Y_DRIFT)
  const gold = agree.filter((h) => h.banner === 'gold').length
  const red = agree.length - gold
  const top: Banner = red > gold ? 'red' : 'gold'
  if (Math.max(gold, red) >= END_HITS && armed(s, now, rearmMs)) return { s: { ...s, hits: [], lastEndAt: now, clear: false }, ended: true, banner: top }
  return { s: { ...s, hits }, ended: false, banner: null }
}

/** A trusted end-of-match sound: counts when the watch is armed, like a screen end. */
export function endWatchSound(s: EndWatch, now: number, rearmMs = END_REARM_MS): { s: EndWatch; ended: boolean } {
  return armed(s, now, rearmMs) ? { s: { ...s, hits: [], lastEndAt: now, clear: false }, ended: true } : { s, ended: false }
}

/** A match end that came from somewhere else (hotkey, sound), or the game just opened: no end counts for a while. */
export const endWatchNoted = (s: EndWatch, now: number): EndWatch => ({ ...s, hits: [], lastEndAt: now, clear: false })

/** You said you're still in a match: stay quiet for a while. */
export const endWatchQuiet = (s: EndWatch, now: number): EndWatch => ({ ...s, hits: [], quietUntil: now + END_QUIET_MS })
