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
/**
 * Decay (cv, 2026-12-18: "DEFINITELY ADD DECAY. THAT IS SO FUN AND COOL"). The first missed day in a row costs this
 * share of effective reps, each further missed day in a row costs one point more, up to FADE_MAX. So one slip is a
 * scratch, a week off costs about a quarter, and a month takes you down to the floor.
 */
export const FADE_START = 0.02
export const FADE_STEP = 0.01
export const FADE_MAX = 0.06
/**
 * Muscle memory: while a group is below its best, each camera-counted rep rebuilds this many reps of size, until it is
 * back at its best. Lifetime reps, the quota and XP still count each rep once.
 */
export const MUSCLE_MEMORY = 2
/** Fading never takes a group below this share of its best. */
export const FADE_FLOOR = 0.25
export const MAX_LEVEL = 21

/** The share a missed day costs when it is the `run`-th missed day in a row (1 = the first). */
export function fadeRate(run: number): number {
  if (run <= 0) return 0
  return Math.min(FADE_MAX, FADE_START + (run - 1) * FADE_STEP)
}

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
  /** Missed days in a row, ending yesterday. 0 when yesterday wasn't missed. */
  missedRun: number
  /** What tonight costs if today ends up missed too (a share of effective reps, before the floor). */
  nextFade: number
  /** Effective reps per group just before the current run of missed days began (equal to now when there's no run). */
  beforeRun: Record<MuscleGroup, number>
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
  let run = 0
  const snapshot = (): Record<MuscleGroup, number> => ({ legs: muscles.legs.effectiveReps, arms: muscles.arms.effectiveReps, chest: muscles.chest.effectiveReps, core: muscles.core.effectiveReps })
  let beforeRun = snapshot()
  if (days.length > 0) {
    for (let key = days[0]!; key <= today; key = nextDayKey(key)) {
      const gained = perDay.get(key)
      if (gained) {
        // Reps always count, even on a day that also counts as missed (quota not reached).
        for (const g of MUSCLE_GROUPS) {
          const m = muscles[g]
          m.lifetimeReps += gained[g]
          // Muscle memory: below your best, reps rebuild double until you're back.
          const memory = Math.min(gained[g], Math.max(0, m.peakReps - m.effectiveReps) / MUSCLE_MEMORY)
          m.effectiveReps += memory * MUSCLE_MEMORY + (gained[g] - memory)
          m.peakReps = Math.max(m.peakReps, m.effectiveReps)
        }
      }
      // Today isn't missed until it's over.
      const missed = key < today && (missedDays ? missedDays.has(key) : !gained)
      if (missed) {
        if (run === 0) beforeRun = snapshot()
        missedCount++
        run++
        const rate = fadeRate(run)
        for (const g of MUSCLE_GROUPS) {
          const m = muscles[g]
          m.effectiveReps = Math.max(m.peakReps * FADE_FLOOR, m.effectiveReps * (1 - rate))
        }
      } else if (key < today) {
        run = 0
      }
    }
  }
  if (run === 0) beforeRun = snapshot()

  let faded = false
  for (const g of MUSCLE_GROUPS) {
    const m = muscles[g]
    m.growth = growthFromReps(m.effectiveReps)
    m.level = levelFromGrowth(m.growth)
    if (m.effectiveReps < m.peakReps - 1e-9) faded = true
  }
  const level = Math.floor(MUSCLE_GROUPS.reduce((sum, g) => sum + muscles[g].level, 0) / MUSCLE_GROUPS.length)
  return { muscles, level, missedDays: missedCount, faded, missedRun: run, nextFade: days.length > 0 ? fadeRate(run + 1) : 0, beforeRun }
}

/** The same fighter shown at other effective reps per group: its best (`peakReps`), or before a run of missed days. */
export function fighterAt(f: FighterState, reps: Record<MuscleGroup, number>): FighterState {
  const muscles = Object.fromEntries(MUSCLE_GROUPS.map((g) => {
    const effectiveReps = Math.max(0, reps[g])
    const growth = growthFromReps(effectiveReps)
    return [g, { ...f.muscles[g], effectiveReps, growth, level: levelFromGrowth(growth) }]
  })) as Record<MuscleGroup, MuscleState>
  const level = Math.floor(MUSCLE_GROUPS.reduce((sum, g) => sum + muscles[g].level, 0) / MUSCLE_GROUPS.length)
  const faded = MUSCLE_GROUPS.some((g) => muscles[g].effectiveReps < muscles[g].peakReps - 1e-9)
  return { ...f, muscles, level, faded }
}

export const peakOf = (f: FighterState): FighterState =>
  fighterAt(f, { legs: f.muscles.legs.peakReps, arms: f.muscles.arms.peakReps, chest: f.muscles.chest.peakReps, core: f.muscles.core.peakReps })

export interface Decay {
  /** Share of total size lost from your best, 0 to 1 (by reps). */
  lost: number
  /** Share lost in the current run of missed days alone. */
  lostThisRun: number
  /** Parts you had at your best and don't show now ("Six-pack"). */
  lostParts: string[]
  /** Parts that disappeared during the current run of missed days. */
  lostThisRunParts: string[]
  /** Camera-counted reps (per group) that still rebuild double before that group is back at its best. */
  memoryReps: Record<MuscleGroup, number>
}

const sumReps = (r: Record<MuscleGroup, number>): number => MUSCLE_GROUPS.reduce((s, g) => s + r[g], 0)

/** How far the fighter has decayed, for the Lobby and the comeback lines. All from the same honest reps. */
export function decayOf(f: FighterState): Decay {
  const eff = { legs: f.muscles.legs.effectiveReps, arms: f.muscles.arms.effectiveReps, chest: f.muscles.chest.effectiveReps, core: f.muscles.core.effectiveReps }
  const peak = { legs: f.muscles.legs.peakReps, arms: f.muscles.arms.peakReps, chest: f.muscles.chest.peakReps, core: f.muscles.core.peakReps }
  const peakSum = sumReps(peak)
  const beforeSum = sumReps(f.beforeRun)
  const now = fighterParts(f)
  const best = fighterParts(peakOf(f))
  const before = fighterParts(fighterAt(f, f.beforeRun))
  const memoryReps = Object.fromEntries(MUSCLE_GROUPS.map((g) => [g, Math.max(0, Math.ceil((peak[g] - eff[g]) / MUSCLE_MEMORY - 1e-9))])) as Record<MuscleGroup, number>
  return {
    lost: peakSum > 0 ? Math.max(0, 1 - sumReps(eff) / peakSum) : 0,
    lostThisRun: beforeSum > 0 ? Math.max(0, 1 - sumReps(eff) / beforeSum) : 0,
    lostParts: FIGHTER_PARTS.filter((p) => best[p.part] > 0 && now[p.part] === 0).map((p) => p.name),
    lostThisRunParts: FIGHTER_PARTS.filter((p) => before[p.part] > 0 && now[p.part] === 0).map((p) => p.name),
    memoryReps
  }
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

/**
 * The fighter's body parts. Level 1 is a bare stick figure: a part appears the first time its group reaches
 * `unlock` effective reps, starts small and fills out until `full`. Later parts unlock later, so the body keeps
 * changing in new places instead of just inflating. Purely visual, derived from the same honest reps.
 */
export type FighterPart =
  | 'biceps' | 'forearms' | 'delts'
  | 'pecs' | 'traps'
  | 'abs_upper' | 'abs_middle' | 'abs_lower' | 'obliques'
  | 'quads' | 'calves' | 'teardrops'

export const FIGHTER_PARTS: ReadonlyArray<{ part: FighterPart; group: MuscleGroup; name: string; unlock: number; full: number }> = [
  { part: 'biceps', group: 'arms', name: 'Biceps', unlock: 1, full: 1500 },
  { part: 'pecs', group: 'chest', name: 'Chest', unlock: 1, full: 2000 },
  { part: 'abs_upper', group: 'core', name: 'Top abs', unlock: 1, full: 1200 },
  { part: 'quads', group: 'legs', name: 'Quads', unlock: 1, full: 2000 },
  { part: 'forearms', group: 'arms', name: 'Forearms', unlock: 40, full: 3000 },
  { part: 'calves', group: 'legs', name: 'Calves', unlock: 40, full: 3000 },
  { part: 'abs_middle', group: 'core', name: 'Middle abs', unlock: 80, full: 2500 },
  { part: 'delts', group: 'arms', name: 'Shoulders', unlock: 150, full: 5000 },
  { part: 'traps', group: 'chest', name: 'Traps', unlock: 250, full: 6000 },
  { part: 'abs_lower', group: 'core', name: 'Six-pack', unlock: 300, full: 4000 },
  { part: 'teardrops', group: 'legs', name: 'Teardrop quads', unlock: 300, full: 6000 },
  { part: 'obliques', group: 'core', name: 'Obliques', unlock: 900, full: 8000 }
]

/** Smallest visible size of a part, so a freshly unlocked one can be seen. */
export const PART_MIN = 0.15

/** 0 while locked, then PART_MIN rising to 1 on a log curve between `unlock` and `full`. */
export function partSize(reps: number, unlock: number, full: number): number {
  if (reps < unlock) return 0
  const t = Math.log1p(reps - unlock) / Math.log1p(full - unlock)
  return PART_MIN + (1 - PART_MIN) * Math.min(1, t)
}

export function fighterParts(f: FighterState): Record<FighterPart, number> {
  return Object.fromEntries(FIGHTER_PARTS.map((p) => [p.part, partSize(f.muscles[p.group].effectiveReps, p.unlock, p.full)])) as Record<FighterPart, number>
}

/** Parts that `after` shows and `before` didn't: "New: forearms". */
export function newParts(before: FighterState, after: FighterState): string[] {
  const b = fighterParts(before)
  const a = fighterParts(after)
  return FIGHTER_PARTS.filter((p) => b[p.part] === 0 && a[p.part] > 0).map((p) => p.name)
}

/** The closest part still to unlock (optionally only among `groups`), in reps of its group, or null. */
export function nextPart(f: FighterState, groups?: readonly MuscleGroup[]): { name: string; group: MuscleGroup; reps: number } | null {
  let best: { name: string; group: MuscleGroup; reps: number } | null = null
  for (const p of FIGHTER_PARTS) {
    if (groups && !groups.includes(p.group)) continue
    const have = f.muscles[p.group].effectiveReps
    if (have >= p.unlock) continue
    const reps = Math.ceil(p.unlock - have)
    if (!best || reps < best.reps) best = { name: p.name, group: p.group, reps }
  }
  return best
}
