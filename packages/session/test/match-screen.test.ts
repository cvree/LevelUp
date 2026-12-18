import { describe, expect, it } from 'vitest'
import { syntheticScreen } from '@readyup/sim'
import { END_QUIET_MS, END_REARM_MS, endWatchNoted, endWatchQuiet, endWatchStep, newEndWatch, readEndScreen, type Frame } from '../src/match-screen'

const toBgra = (f: Frame): Frame => {
  const d = new Uint8Array(f.data)
  for (let i = 0; i < d.length; i += 4) { const r = d[i]!; d[i] = d[i + 2]!; d[i + 2] = r }
  return { ...f, data: d, order: 'bgra' }
}

describe('readEndScreen', () => {
  it('sees a gold VICTORY banner and a red DEFEAT banner', () => {
    expect(readEndScreen(syntheticScreen('victory')).banner).toBe('gold')
    expect(readEndScreen(syntheticScreen('defeat')).banner).toBe('red')
  })
  it('reads Electron BGRA bitmaps the same way', () => {
    expect(readEndScreen(toBgra(syntheticScreen('victory'))).banner).toBe('gold')
    expect(readEndScreen(toBgra(syntheticScreen('play'))).banner).toBeNull()
  })
  it('works at other sizes and aspect ratios', () => {
    expect(readEndScreen(syntheticScreen('defeat', 320, 200)).banner).toBe('red')
    expect(readEndScreen(syntheticScreen('victory', 192, 108)).banner).toBe('gold')
  })
  it('ignores gameplay, a full-screen red damage flash and a big square gold icon', () => {
    for (let seed = 1; seed < 20; seed++) expect(readEndScreen(syntheticScreen('play', 256, 144, seed)).banner).toBeNull()
    expect(readEndScreen(syntheticScreen('red_flash')).banner).toBeNull()
    expect(readEndScreen(syntheticScreen('gold_icon')).banner).toBeNull()
  })
  it('returns nothing for a frame too small or short of data', () => {
    expect(readEndScreen({ width: 10, height: 10, data: new Uint8Array(400), order: 'rgba' }).banner).toBeNull()
    expect(readEndScreen({ width: 256, height: 144, data: new Uint8Array(16), order: 'rgba' }).banner).toBeNull()
  })
})

describe('endWatchStep', () => {
  it('needs two hits in a row, and a miss resets the streak', () => {
    let s = newEndWatch()
    let r = endWatchStep(s, true, 0); s = r.s
    expect(r.ended).toBe(false)
    r = endWatchStep(s, false, 1500); s = r.s
    r = endWatchStep(s, true, 3000); s = r.s
    expect(r.ended).toBe(false)
    r = endWatchStep(s, true, 4500)
    expect(r.ended).toBe(true)
  })
  it('counts one end per screen, then re-arms after two minutes', () => {
    let s = newEndWatch()
    s = endWatchStep(s, true, 0).s
    const first = endWatchStep(s, true, 1500)
    expect(first.ended).toBe(true)
    s = first.s
    for (let t = 3000; t < 1500 + END_REARM_MS; t += 1500) {
      const r = endWatchStep(s, true, t)
      expect(r.ended).toBe(false)
      s = r.s
    }
    expect(endWatchStep(s, true, 1500 + END_REARM_MS).ended).toBe(true)
  })
  it('a hotkey end stops the screen counting the same match again', () => {
    let s = endWatchNoted(newEndWatch(), 0)
    s = endWatchStep(s, true, 1000).s
    expect(endWatchStep(s, true, 2500).ended).toBe(false)
  })
  it('"Still in a match" keeps it quiet for a while', () => {
    let s = endWatchQuiet(newEndWatch(), 0)
    s = endWatchStep(s, true, 1000).s
    expect(endWatchStep(s, true, 2000).ended).toBe(false)
    expect(endWatchStep(s, true, END_QUIET_MS - 1).ended).toBe(false)
    expect(endWatchStep(s, true, END_QUIET_MS).ended).toBe(true)
  })
})
