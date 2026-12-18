import { localDayKey } from './stats'

/**
 * Flex check: one honest body photo a day, taken as part of a ready check. Each day it asks for one specific shot
 * (a face check, a bicep check…) and comes up either just before or just after a set of reps, picked at random per
 * day (seeded by the day and a per-install salt). Pure logic only; photos live encrypted on the user's PC.
 */
export const FLEX_WINDOW_MS = 2 * 60_000

export const FLEX_SHOTS = [
  { id: 'face', name: 'Face check', cue: 'Face the camera, head and shoulders in frame.' },
  { id: 'bicep', name: 'Bicep check', cue: 'Both arms up and flex. Face the camera.' },
  { id: 'front', name: 'Front check', cue: 'Step back, arms relaxed, whole upper body in frame.' },
  { id: 'side', name: 'Side check', cue: 'Turn sideways and stand tall.' },
  { id: 'back', name: 'Back check', cue: 'Turn around, arms a little out from your sides.' },
  { id: 'legs', name: 'Legs check', cue: 'Step back until your legs are in frame.' }
] as const

export type FlexShotId = (typeof FLEX_SHOTS)[number]['id']
export type FlexShot = (typeof FLEX_SHOTS)[number]
/** Before the set starts, or after the last rep, before the Ready screen. */
export type FlexSlot = 'before' | 'after'

export interface FlexPlan {
  slot: FlexSlot
  shot: FlexShot
  /** A flex check is already saved today. */
  done: boolean
}

export function isFlexShotId(v: string): v is FlexShotId {
  return FLEX_SHOTS.some((s) => s.id === v)
}

export function flexShot(id: string | undefined): FlexShot | null {
  return FLEX_SHOTS.find((s) => s.id === id) ?? null
}

function hash(text: string, salt: number): number {
  let h = (2166136261 ^ salt) >>> 0
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995) >>> 0
  return (h ^ (h >>> 15)) >>> 0
}

/** Today's shot and slot, the same all day, different between days and installs. `takenAt`: saved flex checks. */
export function flexPlan(now: number, salt: number, takenAt: readonly number[]): FlexPlan {
  const day = localDayKey(now)
  const h = hash(day, salt)
  const shot = FLEX_SHOTS[h % FLEX_SHOTS.length]!
  // The slot uses different bits from the shot so the two vary independently.
  const slot: FlexSlot = (h >>> 16) % 2 === 0 ? 'before' : 'after'
  return { slot, shot, done: takenAt.some((t) => localDayKey(t) === day) }
}

/** Whether a ready check at `slot` should stop for today's flex check. */
export function flexDueAt(plan: FlexPlan, slot: FlexSlot): boolean {
  return !plan.done && plan.slot === slot
}
