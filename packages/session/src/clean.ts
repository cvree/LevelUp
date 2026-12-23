import type { CleanRun, SessionRecord } from './schemas'

/**
 * Clean streak: camera-counted reps in a row without one that fell short, carried from set to set like an arcade combo.
 * It rewards good reps, never fast ones, and it is replayed from history, so nobody can type or nudge it.
 */
export const NO_RUN: CleanRun = { missed: 0, head: 0, tail: 0, best: 0 }

/** Only your form ends a streak. Losing sight of you, a turned camera or getting into position is not your miss. */
const FORM_MISS: ReadonlySet<string> = new Set(['not_deep_enough', 'no_lockout', 'hips_sagging', 'hips_piking'])

/** One rep event of the set under way. Misses before the first counted rep are warm-up and cost nothing. */
export function cleanStep(run: CleanRun, e: { outcome: string; reason: string }): CleanRun {
  if (e.outcome === 'counted') return { ...run, head: run.missed === 0 ? run.head + 1 : run.head, tail: run.tail + 1, best: Math.max(run.best, run.tail + 1) }
  if (run.best === 0 || !FORM_MISS.has(e.reason)) return run
  return { ...run, missed: run.missed + 1, tail: 0 }
}

export interface CleanStreak { now: number; best: number }

/** The streak after a set, given the streak before it. */
function join(s: CleanStreak, run: CleanRun): CleanStreak {
  const now = run.missed === 0 ? s.now + run.tail : run.tail
  // The reps before the first miss still belonged to the streak you walked in with.
  return { now, best: Math.max(s.best, s.now + run.head, run.best) }
}

/** Replays history, oldest first. Sets from before clean streaks were tracked say nothing either way. */
export function cleanStreak(records: readonly SessionRecord[], live?: CleanRun): CleanStreak {
  let s: CleanStreak = { now: 0, best: 0 }
  for (const r of [...records].sort((a, b) => a.completedAt - b.completedAt)) if (r.move.clean) s = join(s, r.move.clean)
  return live ? join(s, live) : s
}

/** Every rep of a finished set was clean. */
export function isFlawless(m: SessionRecord['move']): boolean {
  return m.override === null && m.clean !== undefined && m.clean.missed === 0 && m.cameraCounted >= m.target
}
