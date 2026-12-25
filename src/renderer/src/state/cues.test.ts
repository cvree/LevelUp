import { describe, expect, it } from 'vitest'
import { CUES } from '@shared/sounds'
import { RECIPES, heatOf, loudest, repNote } from './cues'

describe('sound cues', () => {
  it('has a sound for every moment, and the ones you hear most are over within a second', () => {
    expect(Object.keys(RECIPES).sort()).toEqual([...CUES, 'impact'].sort())
    for (const c of ['tap', 'swoosh', 'miss', 'depth'] as const) expect(RECIPES[c].seconds).toBeLessThan(0.5)
    expect(RECIPES.rep.seconds).toBeLessThan(1)
  })
  it('climbs to the same top note whatever the size of the set', () => {
    for (const target of [1, 5, 10, 30]) {
      const notes = Array.from({ length: target }, (_, i) => repNote(i + 1, target))
      expect(notes).toEqual([...notes].sort((a, b) => a - b))
      expect(notes.at(-1)).toBe(2093)
    }
  })
  it('heats up with your progress, one more for five clean in a row, and never past the top', () => {
    expect([1, 3, 4, 7, 10].map((n) => heatOf(n, 10, 0))).toEqual([0, 0, 1, 2, 3])
    expect(heatOf(5, 10, 5)).toBe(heatOf(5, 10, 4) + 1)
    expect(heatOf(30, 10, 30)).toBe(4)
  })
  it('measures the loudest moment, not the average', () => {
    const s = new Float32Array(1000)
    s.fill(0.5, 300, 400)
    expect(loudest(s, 1000)).toBeCloseTo(0.5)
  })
})
