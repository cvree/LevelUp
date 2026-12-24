import { describe, expect, it } from 'vitest'
import { screenCase, syntheticScreen, type ScreenCase } from '@readyup/sim'
import { END_QUIET_MS, END_REARM_MS, END_WINDOW_MS, endWatchNoted, endWatchQuiet, endWatchSound, endWatchStep, newEndWatch, readEndScreen, type Frame } from '../src/match-screen'

const toBgra = (f: Frame): Frame => {
  const d = new Uint8Array(f.data)
  for (let i = 0; i < d.length; i += 4) { const r = d[i]!; d[i] = d[i + 2]!; d[i + 2] = r }
  return { ...f, data: d, order: 'bgra' }
}

/** The capture sizes LevelUp uses (384x216), the old one, and an ultrawide and a 16:10 screen. */
const SIZES: Array<[number, number]> = [[384, 216], [256, 144], [512, 216], [320, 200]]

type Word = Extract<ScreenCase, { kind: 'word' }>
const VARIANTS: Array<Partial<Word>> = [
  {},
  { size: 0.08 },
  { size: 0.18 },
  { size: 0.06 },
  { y: 0.3 },
  { y: 0.55 },
  { slant: 0.25 },
  { tracking: 0 },
  { tracking: 0, slant: 0.3 },
  { glow: true },
  { dim: 0.8 },
  { dim: 0.25 },
  { x: 0.45 },
  { bloom: true },
  { bloom: true, tracking: 0.5, slant: 0.25 }
]

describe('readEndScreen', () => {
  it('sees a gold VICTORY banner and a red DEFEAT banner', () => {
    expect(readEndScreen(syntheticScreen('victory')).banner).toBe('gold')
    expect(readEndScreen(syntheticScreen('defeat')).banner).toBe('red')
  })

  it('reads Electron BGRA bitmaps the same way', () => {
    expect(readEndScreen(toBgra(syntheticScreen('victory'))).banner).toBe('gold')
    expect(readEndScreen(toBgra(syntheticScreen('play'))).banner).toBeNull()
  })

  it('reads every gold and every red word across sizes, heights, slants, tight letters, glow and dimming', () => {
    const misses: string[] = []
    for (const [w, h] of SIZES) {
      for (const v of VARIANTS) {
        for (const [word, colour, want] of [
          ['VICTORY', 'gold', 'gold'], ['VICTORY', 'pale_gold', 'gold'], ['VICTORY', 'orange_gold', 'gold'], ['DEFEAT', 'red', 'red']
        ] as const) {
          const got = readEndScreen(screenCase({ kind: 'word', word, colour, ...v }, w, h, 5)).banner
          if (got !== want) misses.push(`${w}x${h} ${word} ${colour} ${JSON.stringify(v)} -> ${got}`)
        }
      }
    }
    expect(misses).toEqual([])
  })

  it('reads a red word with no dimmed screen behind it, over a bright sky', () => {
    // By luma a pure red letter is darker than a pale sky; red is measured by its brightest channel instead.
    // Gold keeps its luma bar, which real clips set (the gold word always came with a dimmed screen).
    const misses: string[] = []
    for (const [w, h] of SIZES) {
      for (const v of [{}, { bloom: true }, { slant: 0.25 }, { size: 0.08 }]) {
        const got = readEndScreen(screenCase({ kind: 'word', word: 'DEFEAT', colour: 'red', sky: true, dim: 1, ...v }, w, h, 5)).banner
        if (got !== 'red') misses.push(`${w}x${h} ${JSON.stringify(v)} -> ${got}`)
      }
    }
    expect(misses).toEqual([])
  })

  it('reads the result in other languages too (any word, not a fixed spelling)', () => {
    // Very short gold words (SIEG) fall under the gold bar that keeps gunfire sparks out: a known trade-off.
    expect(readEndScreen(screenCase({ kind: 'word', word: 'VICTORIA', colour: 'gold' }, 384, 216)).banner).toBe('gold')
    expect(readEndScreen(screenCase({ kind: 'word', word: 'NIEDERLAGE', colour: 'red' }, 384, 216)).banner).toBe('red')
    expect(readEndScreen(screenCase({ kind: 'word', word: 'VICTOIRE', colour: 'gold' }, 384, 216)).banner).toBe('gold')
  })

  it('ignores gameplay and the things that look a bit like a banner', () => {
    const fps: string[] = []
    for (const [w, h] of SIZES) {
      for (let seed = 1; seed < 15; seed++) {
        for (const kind of ['play', 'red_flash', 'red_edges', 'gold_icon', 'health_bars', 'kill_feed', 'objective_text', 'big_red_wall', 'wood', 'gold_sparks', 'next_match', 'red_trees'] as const) {
          // The 5x7 test font can't draw text as small as the real 3% "NEXT MATCH" line on the old 144-row capture.
          if (kind === 'next_match' && h < 200) continue
          const got = readEndScreen(screenCase({ kind }, w, h, seed)).banner
          if (got) fps.push(`${w}x${h} ${kind} seed ${seed} -> ${got}`)
        }
      }
    }
    expect(fps).toEqual([])
  })

  it('says how it read the word, for the log', () => {
    const r = readEndScreen(screenCase({ kind: 'word', word: 'VICTORY', colour: 'gold' }, 384, 216))
    expect(r.strokes).toBeGreaterThanOrEqual(5)
    expect(r.y).toBeGreaterThan(0.35)
    expect(r.y).toBeLessThan(0.5)
  })

  it('returns nothing for a frame too small or short of data', () => {
    expect(readEndScreen({ width: 10, height: 10, data: new Uint8Array(400), order: 'rgba' }).banner).toBeNull()
    expect(readEndScreen({ width: 256, height: 144, data: new Uint8Array(16), order: 'rgba' }).banner).toBeNull()
  })
})

describe('endWatchStep', () => {
  it('needs two reads of the same banner within a few seconds, even with a miss between them', () => {
    let s = newEndWatch()
    let r = endWatchStep(s, 'gold', 0); s = r.s
    expect(r.ended).toBe(false)
    r = endWatchStep(s, null, 1000); s = r.s
    expect(r.ended).toBe(false)
    r = endWatchStep(s, 'gold', 2000)
    expect(r.ended).toBe(true)
    expect(r.banner).toBe('gold')
  })

  it('two reads too far apart are two stray frames, not an end', () => {
    let s = endWatchStep(newEndWatch(), 'red', 0).s
    s = endWatchStep(s, null, 2000).s
    expect(endWatchStep(s, 'red', END_WINDOW_MS + 1).ended).toBe(false)
  })

  it('one gold frame and one red frame decide nothing; the colour most reads saw wins', () => {
    let s = endWatchStep(newEndWatch(), 'gold', 0).s
    let r = endWatchStep(s, 'red', 1000); s = r.s
    expect(r.ended).toBe(false)
    r = endWatchStep(s, 'red', 2000)
    expect(r.ended).toBe(true)
    expect(r.banner).toBe('red')
  })

  it('counts one end per screen, then re-arms after three minutes', () => {
    let s = newEndWatch()
    s = endWatchStep(s, 'gold', 0).s
    const first = endWatchStep(s, 'gold', 1000)
    expect(first.ended).toBe(true)
    s = first.s
    for (let t = 2000; t < 1000 + END_REARM_MS; t += 1000) {
      const r = endWatchStep(s, t % 10_000 === 0 ? null : 'gold', t)
      expect(r.ended).toBe(false)
      s = r.s
    }
    // The screen cleared in between (the loop's misses), so once re-armed the next end counts.
    expect(endWatchStep(s, 'gold', 1000 + END_REARM_MS).ended).toBe(true)
  })

  it('the same end screen left up never counts twice, however long it stays', () => {
    let s = endWatchStep(newEndWatch(), 'red', 0).s
    const first = endWatchStep(s, 'red', 1000)
    expect(first.ended).toBe(true)
    s = first.s
    for (let t = 2000; t < 2 * END_REARM_MS; t += 1000) {
      const r = endWatchStep(s, 'red', t)
      expect(r.ended).toBe(false)
      s = r.s
    }
  })

  it('nothing counts in the first minutes after the game opens', () => {
    let s = endWatchNoted(newEndWatch(), 0)
    s = endWatchStep(s, null, 1000).s
    s = endWatchStep(s, 'red', 60_000).s
    expect(endWatchStep(s, 'red', 61_000).ended).toBe(false)
  })

  it('a hotkey end stops the screen counting the same match again', () => {
    let s = endWatchNoted(newEndWatch(), 0)
    s = endWatchStep(s, 'gold', 1000).s
    expect(endWatchStep(s, 'gold', 2000).ended).toBe(false)
  })

  it('"Still in a match" keeps it quiet for a while', () => {
    let s = endWatchQuiet(newEndWatch(), 0)
    s = endWatchStep(s, 'gold', 1000).s
    expect(endWatchStep(s, 'gold', 2000).ended).toBe(false)
    s = endWatchStep(s, null, 3000).s
    s = endWatchStep(s, 'gold', END_QUIET_MS - 1).s
    expect(endWatchStep(s, 'gold', END_QUIET_MS).ended).toBe(true)
  })

  it('a trusted sound ends the match when armed', () => {
    expect(endWatchSound(newEndWatch(), 0).ended).toBe(true)
    expect(endWatchSound(endWatchNoted(newEndWatch(), 0), 1000).ended).toBe(false)
  })
})
