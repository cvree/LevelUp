import { mulberry32 } from './rng'

/**
 * Synthetic game screens (RGBA) for the match-end check: no real captures in the repo. A "play" frame is busy
 * and colourful (with scattered red and gold bits like health bars and ability icons); an "end" frame is that frame
 * dimmed, with the result word drawn in a bold italic block font across the middle.
 *
 * `screenCase` makes the harder versions the reader has to survive: the word at other sizes and heights, pale gold,
 * a colour gradient, letters that touch, the zoom-in at the start of the animation, and the look-alikes that are not
 * an end screen (a row of enemy health bars, the red low-health edge, the kill feed, small gold objective text).
 */
export type SyntheticScreen = 'play' | 'victory' | 'defeat' | 'red_flash' | 'gold_icon'

export type ScreenCase =
  | { kind: 'play' }
  | { kind: 'word'; word: string; colour: 'gold' | 'pale_gold' | 'orange_gold' | 'red'; size?: number; y?: number; x?: number; slant?: number; tracking?: number; dim?: number; glow?: boolean; bloom?: boolean; sky?: boolean }
  | { kind: 'red_flash' }
  | { kind: 'red_edges' }
  | { kind: 'gold_icon' }
  | { kind: 'health_bars' }
  | { kind: 'kill_feed' }
  | { kind: 'objective_text' }
  | { kind: 'big_red_wall' }
  | { kind: 'wood' }
  | { kind: 'gold_sparks' }
  | { kind: 'next_match' }
  | { kind: 'red_trees' }

type Rgb = readonly [number, number, number]
const GOLD: Rgb = [250, 196, 58]
const PALE_GOLD: Rgb = [255, 226, 140]
const ORANGE_GOLD: Rgb = [255, 160, 40]
const RED: Rgb = [228, 48, 56]

/** A 5x7 block font, just the letters the tests use. */
const GLYPHS: Record<string, readonly string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
}

interface Canvas { width: number; height: number; data: Uint8Array; order: 'rgba' }

function canvas(width: number, height: number, seed: number): { c: Canvas; rand: () => number; put: (x: number, y: number, rgb: Rgb, a?: number) => void } {
  const rand = mulberry32(seed)
  const data = new Uint8Array(width * height * 4)
  const put = (x: number, y: number, [r, g, b]: Rgb, a = 1): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const i = (Math.floor(y) * width + Math.floor(x)) * 4
    data[i] = Math.round(data[i]! * (1 - a) + r * a)
    data[i + 1] = Math.round(data[i + 1]! * (1 - a) + g * a)
    data[i + 2] = Math.round(data[i + 2]! * (1 - a) + b * a)
    data[i + 3] = 255
  }
  // Gameplay: smooth muted scenery plus noise.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = rand() * 40
      const i = (y * width + x) * 4
      data[i] = 70 + ((x * 3) % 60) + n; data[i + 1] = 90 + ((y * 2) % 50) + n; data[i + 2] = 110 + n; data[i + 3] = 255
    }
  }
  // Scattered HUD bits in the banner colours.
  for (let k = 0; k < 40; k++) {
    const x = Math.floor(rand() * (width - 4))
    const y = Math.floor(rand() * (height - 3))
    const col = rand() < 0.5 ? RED : GOLD
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 4; dx++) put(x + dx, y + dy, col)
  }
  return { c: { width, height, data, order: 'rgba' }, rand, put }
}

/**
 * Draws `word` with its letters `size` px tall (share of the screen height when under 1), centred at (x, y) as shares
 * of the screen. `slant` shears it like an italic; `tracking` is the gap between letters in font pixels (0 = touching).
 */
function drawWord(cv: ReturnType<typeof canvas>, word: string, colour: (fx: number, fy: number) => Rgb, o: { size: number; x: number; y: number; slant: number; tracking: number; glow: boolean; bloom?: boolean }): void {
  const { width, height } = cv.c
  const mask = o.bloom ? new Uint8Array(width * height) : null
  let last: Rgb = [0, 0, 0]
  const px = Math.max(1, (o.size < 1 ? o.size * height : o.size) / 7)
  const advance = 5 + o.tracking
  const wordW = (word.length * advance - o.tracking) * px
  const left = o.x * width - wordW / 2
  const top = o.y * height - (7 * px) / 2
  for (let li = 0; li < word.length; li++) {
    const g = GLYPHS[word[li]!] ?? GLYPHS[' ']!
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (g[gy]![gx] !== '1') continue
        const x0 = left + (li * advance + gx) * px
        const y0 = top + gy * px
        for (let y = Math.floor(y0); y < Math.ceil(y0 + px); y++) {
          const shear = (top + 7 * px - y) * o.slant
          for (let x = Math.floor(x0 + shear); x < Math.ceil(x0 + px + shear); x++) {
            const col = colour((x - left) / wordW, (y - top) / (7 * px))
            if (o.glow) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) cv.put(x + dx, y + dy, col, 0.35)
            cv.put(x, y, col)
            if (mask && x >= 0 && y >= 0 && x < width && y < height) { mask[y * width + x] = 1; last = col }
          }
        }
      }
    }
  }
  if (!mask) return
  // A heavy bloom, like the real DEFEAT word: a dimmer glow of the same colour fills the thin gaps between letters and
  // spills above and below them.
  const reach = Math.max(1, Math.round(((o.size < 1 ? o.size * height : o.size) / 7) * 0.8))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) continue
      let near = false
      for (let dy = -reach; dy <= reach && !near; dy++) for (let dx = -reach; dx <= reach && !near; dx++) near = mask[(y + dy) * width + x + dx] === 1 && y + dy >= 0 && y + dy < height && x + dx >= 0 && x + dx < width
      if (near) cv.put(x, y, [last[0] * 0.62, last[1] * 0.62, last[2] * 0.62], 0.85)
    }
  }
}

export function screenCase(sc: ScreenCase, width = 256, height = 144, seed = 3): Canvas {
  const cv = canvas(width, height, seed)
  const { c, rand, put } = cv
  const { data } = c
  switch (sc.kind) {
    case 'play':
      return c
    case 'red_flash':
      for (let i = 0; i < data.length; i += 4) { data[i] = Math.min(255, data[i]! + 150); data[i + 1] = data[i + 1]! >> 2; data[i + 2] = data[i + 2]! >> 2 }
      return c
    case 'red_edges': {
      // Low health: a thick red edge all round, fading to the middle.
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const e = Math.min(x / width, y / height, 1 - x / width, 1 - y / height)
        if (e < 0.16) put(x, y, RED, 1 - e / 0.16)
      }
      return c
    }
    case 'gold_icon':
      // A big gold icon in the middle, square rather than a wide word.
      for (let y = Math.floor(height * 0.3); y < height * 0.55; y++) for (let x = Math.floor(width * 0.44); x < width * 0.56; x++) put(x, y, GOLD)
      return c
    case 'health_bars': {
      // A team fight: enemy health bars in a loose row across the middle, each a thin strip of red pips.
      for (let k = 0; k < 6; k++) {
        const bx = Math.floor(width * (0.2 + k * 0.11 + rand() * 0.03))
        const by = Math.floor(height * (0.36 + rand() * 0.06))
        const w = Math.floor(width * 0.07)
        for (let x = bx; x < bx + w; x++) if ((x - bx) % 4 !== 3) for (let y = by; y < by + Math.max(1, Math.round(height * 0.012)); y++) put(x, y, RED)
      }
      return c
    }
    case 'kill_feed': {
      for (let row = 0; row < 4; row++) drawWord(cv, 'ELIMINATED', () => RED, { size: 0.03, x: 0.84, y: 0.08 + row * 0.05, slant: 0, tracking: 1, glow: false })
      return c
    }
    case 'objective_text':
      drawWord(cv, 'CAPTURE', () => GOLD, { size: 0.025, x: 0.5, y: 0.16, slant: 0, tracking: 1, glow: false })
      return c
    case 'big_red_wall':
      // Standing in front of a big red wall: lots of red, but no letters in it.
      for (let y = Math.floor(height * 0.3); y < height * 0.62; y++) for (let x = Math.floor(width * 0.1); x < width * 0.9; x++) put(x, y, [200 + rand() * 30, 40, 50])
      return c
    case 'wood': {
      // Sunlit wooden planks across the middle: gold-ish, with darker seams and legs, but little contrast.
      for (let y = Math.floor(height * 0.38); y < height * 0.56; y++) {
        for (let x = Math.floor(width * 0.3); x < width * 0.7; x++) {
          const seam = x % 9 === 0 || (y > height * 0.44 && x % 23 < 2)
          const g = rand() * 14
          put(x, y, seam ? [150 + g, 112 + g, 60] : [212 + g, 160 + g, 78 + g / 2])
        }
      }
      return c
    }
    case 'gold_sparks': {
      // Gunfire and ability sparks round the crosshair: lots of short gold streaks in a band across the middle
      // (seen in cv's real clips, 2026-12-23).
      for (let k = 0; k < 70; k++) {
        const x = Math.floor(width * (0.3 + rand() * 0.4))
        const y = Math.floor(height * (0.42 + rand() * 0.14))
        const len = 2 + Math.floor(rand() * height * 0.06)
        const dx = rand() < 0.5 ? 1 : 0
        for (let i = 0; i < len; i++) put(x + i * dx, y + i * (1 - dx), [255, 205 + rand() * 40, 60])
      }
      return c
    }
    case 'next_match':
      // After the match: small gold "NEXT MATCH 10" in the middle of a dark screen (a real Overwatch summary screen).
      for (let i = 0; i < data.length; i += 4) { data[i] = data[i]! * 0.25; data[i + 1] = data[i + 1]! * 0.25; data[i + 2] = data[i + 2]! * 0.3 }
      drawWord(cv, 'NEXT MATCH 10', () => ORANGE_GOLD, { size: 0.03, x: 0.5, y: 0.5, slant: 0.2, tracking: 1, glow: false })
      return c
    case 'red_trees': {
      // Red autumn trees against a bright sky (cv's Kings Row clip, 2026-12-23): clumps of darker red leaves with
      // trunks, across the middle, and the sky bright between them.
      for (let y = Math.floor(height * 0.2); y < height * 0.6; y++) for (let x = 0; x < width; x++) put(x, y, [190, 205, 220])
      for (let k = 0; k < 9; k++) {
        const cx = width * (0.2 + k * 0.075)
        const cy = height * (0.36 + rand() * 0.06)
        const r = height * (0.05 + rand() * 0.03)
        for (let y = Math.floor(cy - r); y < cy + r * 1.6; y++) {
          for (let x = Math.floor(cx - r); x < cx + r; x++) {
            const inCrown = (x - cx) ** 2 + (y - cy) ** 2 < r * r && rand() < 0.75
            const trunk = Math.abs(x - cx) < r * 0.15 && y > cy
            if (inCrown || trunk) put(x, y, trunk ? [120, 30, 28] : [150 + rand() * 30, 28, 30])
          }
        }
      }
      return c
    }
    case 'word': {
      const dim = sc.dim ?? 0.5
      for (let i = 0; i < data.length; i += 4) { data[i] = data[i]! * dim; data[i + 1] = data[i + 1]! * dim; data[i + 2] = data[i + 2]! * dim }
      // No dimmed end screen: the word stands over a bright sky, brighter than a pure red letter by luma.
      if (sc.sky) for (let y = Math.floor(height * 0.15); y < height * 0.7; y++) for (let x = 0; x < width; x++) put(x, y, [150, 165, 185])
      const base = sc.colour === 'gold' ? GOLD : sc.colour === 'pale_gold' ? PALE_GOLD : sc.colour === 'orange_gold' ? ORANGE_GOLD : RED
      // Gold words get a top-to-bottom gradient from pale to orange, the way game titles are lit.
      const colour = sc.colour === 'orange_gold'
        ? (_fx: number, fy: number): Rgb => [255, Math.round(215 - fy * 80), Math.round(90 - fy * 60)]
        : (): Rgb => base
      drawWord(cv, sc.word, colour, { size: sc.size ?? 0.12, x: sc.x ?? 0.5, y: sc.y ?? 0.42, slant: sc.slant ?? 0, tracking: sc.tracking ?? 1, glow: sc.glow ?? false, bloom: sc.bloom ?? false })
      return c
    }
  }
}

export function syntheticScreen(kind: SyntheticScreen, width = 256, height = 144, seed = 3): Canvas {
  if (kind === 'victory') return screenCase({ kind: 'word', word: 'VICTORY', colour: 'gold' }, width, height, seed)
  if (kind === 'defeat') return screenCase({ kind: 'word', word: 'DEFEAT', colour: 'red' }, width, height, seed)
  return screenCase({ kind }, width, height, seed)
}
