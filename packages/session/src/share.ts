import type { SessionRecord } from './schemas'
import { fighterState, type FighterState } from './fighter'
import { progressState } from './progress'

/**
 * What a share card says. Pure: picks the most brag-worthy thing about the latest ready check (or about today
 * when there's no session), so the renderer only has to draw it. Text only: a card never holds camera images.
 */
export type ShareKind = 'level_up' | 'streak' | 'quota' | 'session' | 'profile'

export interface ShareStat { label: string; value: string }

export interface ShareCard {
  kind: ShareKind
  /** Small line above the tag, e.g. "JUST HIT". */
  kicker: string
  /** The big spray-painted word, e.g. "LEVEL UP". Words only (the Street font is for letters, not numbers). */
  tag: string
  /** The number that matters, drawn big in the app's display font, e.g. { value: '7', label: 'LEVEL' }. */
  badge: { value: string; label: string }
  /** One line under the tag. */
  line: string
  stats: ShareStat[]
  fighter: FighterState
  /** Your player level (the fighter's own muscle level is a different number). */
  level: number
}

/** Streak lengths worth a card of their own. */
export const STREAK_MILESTONES: readonly number[] = [3, 7, 14, 30, 50, 100, 200, 365]

export function shareCardFor(records: readonly SessionRecord[], now: number, quota: number, sessionId?: string): ShareCard {
  const after = progressState(records, now, quota)
  const missed = new Set(after.days.filter((d) => d.missed && !d.frozen).map((d) => d.key))
  const fighter = fighterState(records, now, missed)
  const session = sessionId ? records.find((r) => r.id === sessionId) : undefined
  const before = session ? progressState(records.filter((r) => r.id !== sessionId), now, quota) : after

  const lifetime = records.reduce((n, r) => n + r.move.cameraCounted, 0)
  const stats: ShareStat[] = session
    ? [
        { label: 'Focus', value: `${Math.round(session.focus.measuredMs / 60_000)}m` },
        { label: 'Streak', value: `${after.streak}d` },
        { label: 'Today', value: `${after.today.reps}/${after.quota}` },
        { label: 'Lifetime reps', value: String(lifetime) }
      ]
    : [
        { label: 'Total XP', value: String(after.xp) },
        { label: 'Streak', value: `${after.streak}d` },
        { label: 'Today', value: `${after.today.reps}/${after.quota}` },
        { label: 'Lifetime reps', value: String(lifetime) }
      ]

  const base = { stats, fighter, level: after.level }
  if (session && after.level > before.level) {
    return { ...base, kind: 'level_up', kicker: 'JUST HIT', tag: 'LEVEL UP', badge: { value: String(after.level), label: 'Level' }, line: `${after.xp} XP, every rep counted by the camera.` }
  }
  const metNow = after.today.met && !before.today.met
  if (metNow && STREAK_MILESTONES.includes(after.streak)) {
    return { ...base, kind: 'streak', kicker: 'STREAK', tag: 'ON FIRE', badge: { value: String(after.streak), label: 'Days in a row' }, line: 'Hit the daily quota every single day.' }
  }
  if (metNow) {
    return { ...base, kind: 'quota', kicker: 'DAILY QUOTA', tag: 'SMASHED', badge: { value: String(after.today.reps), label: 'Reps today' }, line: after.streak > 1 ? `${after.streak}-day streak still alive.` : 'Quota done. Streak started.' }
  }
  if (session) {
    const reps = session.move.cameraCounted
    return { ...base, kind: 'session', kicker: 'READY CHECK', tag: 'LOCKED IN', badge: { value: String(reps), label: 'Reps this set' }, line: 'Focused first, earned the game after.' }
  }
  return { ...base, kind: 'profile', kicker: 'MY FIGHTER', tag: fighter.faded ? 'COMEBACK' : 'NO SHORTCUTS', badge: { value: String(after.level), label: 'Level' }, line: after.streak > 0 ? `${after.streak}-day streak. Come get some.` : 'Built from real reps. Come get some.' }
}
