import type { SessionRecord } from './schemas'
import { localDayKey } from './stats'

/**
 * Daily quota, streak and XP: Duolingo-style stakes, with a grin. All derived from history; nothing stored.
 * Only camera-counted reps count toward the quota, the same rule as every camera total in LevelUp.
 */

export const DEFAULT_DAILY_QUOTA = 30
/** XP rules. */
export const XP_PER_REP = 2
/** Study time from older versions keeps the XP it earned. */
export const XP_PER_FOCUS_MINUTE = 1
export const XP_QUOTA_BONUS = 25
export const XP_STREAK_BONUS_PER_DAY = 5
export const XP_STREAK_BONUS_MAX_DAYS = 7
/** A missed quota costs this much XP (never below zero, so levels can drop but not go negative). */
export const XP_MISSED_QUOTA = 40
/** Doing double your quota earns a streak freeze; at most this many held. */
export const MAX_FREEZES = 2

/** Total XP needed to reach `level` (level 1 = 0 XP, level 2 = 60, level 3 = 180, level 4 = 360 …). */
export function xpForLevel(level: number): number {
  return 30 * (level - 1) * level
}

export function levelFromXp(xp: number): number {
  let level = 1
  while (xpForLevel(level + 1) <= xp) level++
  return level
}

export interface DayProgress {
  key: string
  reps: number
  focusMinutes: number
  met: boolean
  /** A past day with the quota not met. */
  missed: boolean
  /** A missed day covered by a streak freeze. */
  frozen: boolean
  xpDelta: number
}

export interface ProgressState {
  quota: number
  today: { reps: number; remaining: number; met: boolean; percent: number }
  /** Consecutive days with the quota met (or frozen), counting today only once it's met. */
  streak: number
  /** True when the streak is alive but today's quota isn't done yet. */
  streakAtRisk: boolean
  freezes: number
  xp: number
  level: number
  xpIntoLevel: number
  xpForNextLevel: number
  /** Days replayed, oldest first (from the first day with any activity to today). */
  days: DayProgress[]
}

function nextDayKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return localDayKey(new Date(y, m - 1, d + 1, 12).getTime())
}

export function progressState(records: readonly SessionRecord[], now: number, quota: number = DEFAULT_DAILY_QUOTA): ProgressState {
  const perDay = new Map<string, { reps: number; focusMs: number }>()
  for (const r of records) {
    const key = localDayKey(r.completedAt)
    const d = perDay.get(key) ?? { reps: 0, focusMs: 0 }
    d.reps += r.move.cameraCounted
    d.focusMs += r.focus.measuredMs
    perDay.set(key, d)
  }
  const today = localDayKey(now)
  const days: DayProgress[] = []
  let xp = 0
  let streak = 0
  let freezes = 0
  const first = [...perDay.keys()].sort()[0]
  if (first) {
    for (let key = first; key <= today; key = nextDayKey(key)) {
      const d = perDay.get(key) ?? { reps: 0, focusMs: 0 }
      const focusMinutes = Math.floor(d.focusMs / 60_000)
      const met = d.reps >= quota
      const isToday = key === today
      let missed = false
      let frozen = false
      let delta = d.reps * XP_PER_REP + focusMinutes * XP_PER_FOCUS_MINUTE
      if (met) {
        streak++
        delta += XP_QUOTA_BONUS + Math.min(streak, XP_STREAK_BONUS_MAX_DAYS) * XP_STREAK_BONUS_PER_DAY
        if (d.reps >= quota * 2) freezes = Math.min(MAX_FREEZES, freezes + 1)
      } else if (!isToday) {
        missed = true
        if (freezes > 0 && streak > 0) {
          freezes--
          frozen = true
        } else {
          streak = 0
          delta -= XP_MISSED_QUOTA
        }
      }
      xp = Math.max(0, xp + delta)
      days.push({ key, reps: d.reps, focusMinutes, met, missed, frozen, xpDelta: delta })
    }
  }
  const t = perDay.get(today) ?? { reps: 0, focusMs: 0 }
  const level = levelFromXp(xp)
  return {
    quota,
    today: { reps: t.reps, remaining: Math.max(0, quota - t.reps), met: t.reps >= quota, percent: Math.min(1, t.reps / quota) },
    streak,
    streakAtRisk: streak > 0 && t.reps < quota,
    freezes,
    xp,
    level,
    xpIntoLevel: xp - xpForLevel(level),
    xpForNextLevel: xpForLevel(level + 1) - xpForLevel(level),
    days
  }
}

/** XP a single finished session earned on its own (for the Ready screen). */
export function sessionXp(record: Pick<SessionRecord, 'move' | 'focus'>): number {
  return record.move.cameraCounted * XP_PER_REP + Math.floor(record.focus.measuredMs / 60_000) * XP_PER_FOCUS_MINUTE
}
