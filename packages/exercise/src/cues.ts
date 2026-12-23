import type { ExerciseDefinition, ReasonCode } from './types'

/**
 * What LevelUp says out loud during a set. You can't read a screen face down in a push-up, so every rep gets a
 * word or two you can act on before the next one. The full reason stays on screen.
 */
export function countCue(count: number, target: number): string {
  return target - count === 1 && target > 2 ? `${count}. One more.` : String(count)
}

/** A few words for a rep that didn't count, or null when there is nothing useful to say mid-set. */
export function missCue(reason: ReasonCode, def: Pick<ExerciseDefinition, 'cues'>): string | null {
  switch (reason) {
    case 'not_deep_enough': return def.cues.deeper
    case 'no_lockout': return def.cues.lockout
    case 'camera_angle': return 'Turn your side to the camera.'
    case 'hips_sagging': return 'Hips up.'
    case 'hips_piking': return 'Hips down.'
    case 'too_fast': return 'Slow it down.'
    case 'too_slow': return 'Start again from the top.'
    case 'tracking_lost': return 'Lost you. Do that one again.'
    case 'camera_interrupted': return 'The camera stopped.'
    // Usually someone getting into or out of position, so talking would only nag.
    case 'not_in_position': case 'other_exercise': case 'counted': return null
  }
}

/** The same correction isn't repeated within this long: said once, it was heard. */
export const CUE_REPEAT_MS = 4000

export class CueThrottle {
  private last: { text: string; t: number } | null = null
  allow(text: string, t: number): boolean {
    if (this.last && this.last.text === text && t - this.last.t < CUE_REPEAT_MS) return false
    this.last = { text, t }
    return true
  }
}
