import { describe, expect, it } from 'vitest'
import { CUES } from '@shared/sounds'
import { RECIPES, loudest, repNote } from './cues'

describe('sound cues', () => {
  it('has a sound for every moment, and the ones you hear most are under half a second', () => {
    expect(Object.keys(RECIPES).sort()).toEqual([...CUES].sort())
    for (const c of ['tap', 'swoosh', 'rep', 'miss'] as const) expect(RECIPES[c].seconds).toBeLessThan(0.5)
  })
  it('climbs to the same top note whatever the size of the set', () => {
    for (const target of [1, 5, 10, 30]) {
      const notes = Array.from({ length: target }, (_, i) => repNote(i + 1, target))
      expect(notes).toEqual([...notes].sort((a, b) => a - b))
      expect(notes.at(-1)).toBe(2093)
    }
  })
  it('measures the loudest moment, not the average', () => {
    const s = new Float32Array(1000)
    s.fill(0.5, 300, 400)
    expect(loudest(s, 1000)).toBeCloseTo(0.5)
  })
})
