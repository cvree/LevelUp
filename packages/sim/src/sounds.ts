import { gaussian, mulberry32 } from './rng'

/**
 * Synthetic band-loudness frames (24 bands, 10 a second) for the match-end sound check: no real audio in the repo.
 * "noise" is game background; "victory" and "defeat" are two different tonal stings; "gunfire" is broadband bursts.
 */
export type SyntheticSound = 'noise' | 'victory' | 'defeat' | 'gunfire'

const BANDS = 24
const STINGS: Record<'victory' | 'defeat', number[]> = { victory: [5, 9, 12, 16], defeat: [3, 7, 8, 19] }

export function syntheticSound(kind: SyntheticSound, frames: number, seed = 5, gainDb = 0): number[][] {
  const rand = mulberry32(seed)
  const out: number[][] = []
  for (let t = 0; t < frames; t++) {
    const f: number[] = []
    for (let b = 0; b < BANDS; b++) {
      let v = -78 - b * 0.4 + gaussian(rand) * 3
      if (kind === 'gunfire' && t % 4 === 0) v = -40 + gaussian(rand) * 4
      if (kind === 'victory' || kind === 'defeat') {
        const notes = STINGS[kind]
        const step = Math.floor(t / 5) % notes.length
        if (b === notes[step] || b === notes[step]! + 1 || b === notes[(step + 1) % notes.length]! + 1) v = -28 - t * 0.6 + gaussian(rand) * 1.5
      }
      f.push(v + gainDb)
    }
    out.push(f)
  }
  return out
}
