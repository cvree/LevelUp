import { localDayKey } from './stats'

/**
 * Flex check: a BeReal-style daily body photo. Once a day, at a time nobody can predict (seeded by the day and a
 * per-install salt), a two-minute window opens. Late shots are allowed and marked late. One per day.
 * Pure timing logic only; photos themselves live encrypted on the user's PC and never pass through here.
 */
export const FLEX_WINDOW_MS = 2 * 60_000
/** The window opens between these local hours. */
export const FLEX_EARLIEST_HOUR = 11
export const FLEX_LATEST_HOUR = 20

export type FlexPhase = 'waiting' | 'open' | 'late' | 'done'

export interface FlexStatus {
  phase: FlexPhase
  /** When today's window opens (epoch ms). */
  opensAt: number
  /** When it closes; after this a shot is marked late. */
  closesAt: number
  /** Milliseconds left in the window while it's open. */
  remainingMs: number
}

function hash(text: string, salt: number): number {
  let h = (2166136261 ^ salt) >>> 0
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995) >>> 0
  return (h ^ (h >>> 15)) >>> 0
}

/** When the flex check opens on the local day containing `t`. */
export function flexOpensAt(t: number, salt: number): number {
  const d = new Date(t)
  const span = (FLEX_LATEST_HOUR - FLEX_EARLIEST_HOUR) * 60
  const minute = hash(localDayKey(t), salt) % span
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), FLEX_EARLIEST_HOUR, minute).getTime()
}

/** `takenAt`: times of saved flex checks (any day). */
export function flexStatus(now: number, salt: number, takenAt: readonly number[]): FlexStatus {
  const opensAt = flexOpensAt(now, salt)
  const closesAt = opensAt + FLEX_WINDOW_MS
  const today = localDayKey(now)
  if (takenAt.some((t) => localDayKey(t) === today)) return { phase: 'done', opensAt, closesAt, remainingMs: 0 }
  if (now < opensAt) return { phase: 'waiting', opensAt, closesAt, remainingMs: 0 }
  if (now < closesAt) return { phase: 'open', opensAt, closesAt, remainingMs: closesAt - now }
  return { phase: 'late', opensAt, closesAt, remainingMs: 0 }
}

/** Whether a shot taken at `t` was late for its day's window. */
export function flexIsLate(t: number, salt: number): boolean {
  return t >= flexOpensAt(t, salt) + FLEX_WINDOW_MS
}
