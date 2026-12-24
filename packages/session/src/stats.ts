import type { SessionRecord } from './schemas'
import { isFlawless } from './clean'

const DAY = 86_400_000

export function localDayKey(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export interface WeekTotals {
  readyChecks: number
  focusMs: number
  /** Camera-counted reps only, by exercise id. Corrections and self-reported reps are excluded. */
  cameraReps: Record<string, number>
  corrections: number
  overrides: number
  gameSessions: number
  matchesLogged: number
}

export function weekTotals(records: readonly SessionRecord[], now: number): WeekTotals {
  const from = now - 7 * DAY
  const t: WeekTotals = { readyChecks: 0, focusMs: 0, cameraReps: {}, corrections: 0, overrides: 0, gameSessions: 0, matchesLogged: 0 }
  for (const r of records) {
    if (r.completedAt < from) continue
    if (r.status === 'ready') t.readyChecks++
    t.focusMs += r.focus.measuredMs
    t.cameraReps[r.move.exerciseId] = (t.cameraReps[r.move.exerciseId] ?? 0) + r.move.cameraCounted
    t.corrections += r.move.corrections.length
    if (r.move.override) t.overrides++
    t.gameSessions += r.launches.filter((l) => l.ok).length
    t.matchesLogged += r.matches.length
  }
  return t
}

// ---------------------------------------------------------------- match history

export interface ActivityDay {
  key: string
  reps: number
  /** 0 nothing, 1 under half the quota, 2 under it, 3 quota met, 4 doubled. */
  level: 0 | 1 | 2 | 3 | 4
  isToday: boolean
  /** Later this week. */
  future: boolean
  t: number
}

/** Camera-counted reps per day as columns of weeks (Monday first), the last one holding today. */
export function activityWeeks(records: readonly SessionRecord[], now: number, quota: number, weeks = 12): ActivityDay[][] {
  const reps = new Map<string, number>()
  for (const r of records) {
    const key = localDayKey(r.completedAt)
    reps.set(key, (reps.get(key) ?? 0) + r.move.cameraCounted)
  }
  const d = new Date(now)
  const sinceMonday = (d.getDay() + 6) % 7
  const today = localDayKey(now)
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, i) => {
    // Calendar days at noon, not multiples of 24 h: a clock change never repeats or drops a day.
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday - (weeks - 1 - w) * 7 + i, 12).getTime()
    const key = localDayKey(t)
    const n = reps.get(key) ?? 0
    const level = n === 0 ? 0 : n >= quota * 2 ? 4 : n >= quota ? 3 : n * 2 >= quota ? 2 : 1
    return { key, reps: n, level, isToday: key === today, future: key > today, t }
  }))
}

export interface CareerTotals {
  reps: number
  /** Finished sets with at least one camera-counted rep. */
  sets: number
  flawless: number
  focusMs: number
  bestDay: number
  wins: number
  losses: number
}

/** Everything you've done, camera-counted reps only. */
export function careerTotals(records: readonly SessionRecord[]): CareerTotals {
  const c: CareerTotals = { reps: 0, sets: 0, flawless: 0, focusMs: 0, bestDay: 0, wins: 0, losses: 0 }
  const days = new Map<string, number>()
  for (const r of records) {
    const n = r.move.cameraCounted
    const key = localDayKey(r.completedAt)
    days.set(key, (days.get(key) ?? 0) + n)
    c.reps += n
    if (r.status === 'ready' && n > 0) c.sets++
    if (isFlawless(r.move)) c.flawless++
    c.focusMs += r.focus.measuredMs
    for (const m of r.matches) {
      if (m.result === 'win') c.wins++
      else if (m.result === 'loss') c.losses++
    }
  }
  c.bestDay = Math.max(0, ...days.values())
  return c
}

/** A set on its own, with no focus block before it. */
export function isSetOnly(r: SessionRecord): boolean {
  return r.focus.targetMs === 0
}

/** Sets in a row without a focus block before Home leads with the set. */
export const SETS_BEFORE_LEAD = 3

/** What Home leads with: the set for somebody whose latest sessions were all sets, focus for everybody else. */
export function homeLead(records: readonly SessionRecord[]): 'focus' | 'set' {
  const last = [...records].sort((a, b) => b.completedAt - a.completedAt).slice(0, SETS_BEFORE_LEAD)
  return last.length === SETS_BEFORE_LEAD && last.every(isSetOnly) ? 'set' : 'focus'
}
