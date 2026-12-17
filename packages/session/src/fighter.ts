import type { SessionRecord } from './schemas'
import { localDayKey } from './stats'

/**
 * "Your fighter": a stick figure that builds muscle from the reps the camera actually counted, and slowly goes
 * soft when you stop. Pure and deterministic: everything is derived from history, nothing is stored.
 */

export type MuscleGroup = 'legs' | 'arms' | 'chest' | 'core'
export const MUSCLE_GROUPS: readonly MuscleGroup[] = ['legs', 'arms', 'chest', 'core']

/** Which groups each exercise feeds, and how much one rep counts. Plank (timed, later) counts at 3×. */
export const FEEDS: Readonly<Record<string, ReadonlyArray<{ group: MuscleGroup; weight: number }>>> = {
  squat: [{ group: 'legs', weight: 1 }],
  push_up: [{ group: 'arms', weight: 1 }, { group: 'chest', weight: 1 }],
  knee_push_up: [{ group: 'arms', weight: 1 }, { group: 'chest', weight: 1 }],
  sit_up: [{ group: 'core', weight: 1 }],
  plank: [{ group: 'core', weight: 3 }]
}

/** Growth curve: fast early gains, slow later, full size at about 8,000 reps of one group. */
export const GROWTH_SCALE = 1200
export const GROWTH_FULL = 8000
/** Each past day without a single camera-counted rep costs this share of effective reps. */
export const FADE_PER_MISSED_DAY = 0.015
/** Fading never takes a group below this share of its best. */
export const FADE_FLOOR = 0.25
export const MAX_LEVEL = 21

export function growthFromReps(reps: number): number {
  if (reps <= 0) return 0
  return Math.min(1, Math.log1p(reps / GROWTH_SCALE) / Math.log1p(GROWTH_FULL / GROWTH_SCALE))
}

export function levelFromGrowth(growth: number): number {
  return Math.min(MAX_LEVEL, 1 + Math.floor(growth * 20))
}

export interface MuscleState {
  /** Lifetime camera-counted reps that fed this group (weighted). Never goes down. */
  lifetimeReps: number
  /** Reps after fading: what the fighter currently shows. */
  effectiveReps: number
  /** The most effective reps this group ever reached. */
  peakReps: number
  growth: number
  level: number
}

export interface FighterState {
  muscles: Record<MuscleGroup, MuscleState>
  /** Average of the group levels, rounded down. */
  level: number
  /** Past days (before today) without any camera-counted rep, since the first one. */
  missedDays: number
  /** True while the fighter is below its best because of missed days. */
  faded: boolean
}

function nextDayKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return localDayKey(new Date(y, m - 1, d + 1, 12).getTime())
}

/**
 * Replays history day by day. Only `move.cameraCounted` counts: corrections, self-reported reps and overrides
 * add nothing, the same rule as every camera-counted total in LevelUp. `missedDays` (local day keys) says which
 * past days fade the fighter, normally the days the daily quota was missed and no streak freeze covered;
 * without it, a past day with no camera-counted reps at all is missed.
 */
export function fighterState(records: readonly SessionRecord[], now: number, missedDays?: ReadonlySet<string>): FighterState {
  const perDay = new Map<string, Record<MuscleGroup, number>>()
  for (const r of records) {
    const feeds = FEEDS[r.move.exerciseId]
    if (!feeds || r.move.cameraCounted <= 0) continue
    const key = localDayKey(r.completedAt)
    const day = perDay.get(key) ?? { legs: 0, arms: 0, chest: 0, core: 0 }
    for (const f of feeds) day[f.group] += r.move.cameraCounted * f.weight
    perDay.set(key, day)
  }

  const muscles = Object.fromEntries(MUSCLE_GROUPS.map((g) => [g, { lifetimeReps: 0, effectiveReps: 0, peakReps: 0, growth: 0, level: 1 }])) as Record<MuscleGroup, MuscleState>
  const today = localDayKey(now)
  const days = [...perDay.keys()].sort()
  let missedCount = 0
  if (days.length > 0) {
    for (let key = days[0]!; key <= today; key = nextDayKey(key)) {
      const gained = perDay.get(key)
      if (gained) {
        // Reps always count, even on a day that also counts as missed (quota not reached).
        for (const g of MUSCLE_GROUPS) {
          const m = muscles[g]
          m.lifetimeReps += gained[g]
          m.effectiveReps += gained[g]
          m.peakReps = Math.max(m.peakReps, m.effectiveReps)
        }
      }
      // Today isn't missed until it's over.
      const missed = key < today && (missedDays ? missedDays.has(key) : !gained)
      if (missed) {
        missedCount++
        for (const g of MUSCLE_GROUPS) {
          const m = muscles[g]
          m.effectiveReps = Math.max(m.peakReps * FADE_FLOOR, m.effectiveReps * (1 - FADE_PER_MISSED_DAY))
        }
      }
    }
  }

  let faded = false
  for (const g of MUSCLE_GROUPS) {
    const m = muscles[g]
    m.growth = growthFromReps(m.effectiveReps)
    m.level = levelFromGrowth(m.growth)
    if (m.effectiveReps < m.peakReps - 1e-9) faded = true
  }
  const level = Math.floor(MUSCLE_GROUPS.reduce((sum, g) => sum + muscles[g].level, 0) / MUSCLE_GROUPS.length)
  return { muscles, level, missedDays: missedCount, faded }
}

/**
 * Gear the fighter wears at each player level (the LV shown everywhere, from XP). Purely visual. XP comes only from
 * camera-counted reps, and levels can be lost, so gear can be lost too.
 */
export type FighterGear = 'headband' | 'wraps' | 'aura' | 'sparks' | 'halo'
export const GEAR_LEVELS: ReadonlyArray<{ gear: FighterGear; level: number; name: string }> = [
  { gear: 'headband', level: 3, name: 'Headband' },
  { gear: 'wraps', level: 6, name: 'Hand wraps' },
  { gear: 'aura', level: 10, name: 'Aura' },
  { gear: 'sparks', level: 15, name: 'Lightning fists' },
  { gear: 'halo', level: 25, name: 'Halo' }
]

export function gearFor(level: number): FighterGear[] {
  return GEAR_LEVELS.filter((g) => level >= g.level).map((g) => g.gear)
}

/** The next piece of gear to chase, or null at max. */
export function nextGear(level: number): { name: string; level: number } | null {
  const g = GEAR_LEVELS.find((x) => level < x.level)
  return g ? { name: g.name, level: g.level } : null
}
