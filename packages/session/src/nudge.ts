import type { ProgressState } from './progress'

/**
 * Evening quota nudge copy: stakes with a grin. Says exactly what's left and what's at risk, never shames.
 * Returns null when there's nothing to nudge about (quota met).
 */
export interface Nudge { title: string; body: string }

export function quotaNudge(p: ProgressState): Nudge | null {
  if (p.today.met) return null
  const left = p.today.remaining
  const reps = left === 1 ? '1 rep' : `${left} reps`
  if (p.streak >= 2 && p.freezes === 0) {
    return { title: `${p.streak}-day streak on the line`, body: `${reps} left today. Your fighter is getting nervous. One set saves it.` }
  }
  if (p.streak >= 2) {
    return { title: `${reps} to keep the streak`, body: `You have a freeze, but why spend it? ${p.streak} days and counting.` }
  }
  if (p.today.reps > 0) {
    return { title: `So close: ${reps} left`, body: 'Finish the daily quota before bed. Your fighter will thank you.' }
  }
  return { title: 'Your fighter misses you', body: `Daily quota: ${reps}. One set before bed keeps the XP from slipping.` }
}
