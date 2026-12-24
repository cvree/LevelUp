import { progressState } from './progress'
import { OW_TIERS, TIER_NAME, rankValue, type OwTier } from './rank'
import type { SessionRecord } from './schemas'
import { isFlawless } from './clean'
import { isSkipped } from './session'
import { localDayKey } from './stats'

/**
 * Gym rank: LevelUp's own ranked ladder, on the same tiers as Overwatch (Bronze 5 to Champion 1). Every ready check is a
 * ranked match that wins or loses Gym SR; a missed day costs SR too. Derived from history every time, so nothing new is
 * stored and nothing can drift. Honest like everything else: only camera-counted reps earn it. Skipping a set
 * costs SR, and a set under `RANKED_SET_REPS` earns less. Hand overrides from older versions play unranked.
 */

export const DIVISION_SR = 100
export const TIER_SR = 500
/** Champion 1 starts here; SR above it still counts but the emblem stays Champion 1. */
export const TOP_SR = (OW_TIERS.length * 5 - 1) * DIVISION_SR
export const PLACEMENT_MATCHES = 5
/** Placements start you hidden at Silver 5 and count double, so five good sets land you somewhere that feels earned. */
export const PLACEMENT_START_SR = 500
export const PLACEMENT_MULTIPLIER = 2

/** A set this size or bigger earns full SR. Smaller ones earn their share, so a 1-rep routine can't farm the ladder. */
export const RANKED_SET_REPS = 8

export const SR = {
  /** A full set (camera reps = target). Scales with how much of the set the camera counted, up to 1.5x. */
  fullSet: 16,
  fullFocus: 6,
  streakPerWin: 2,
  streakMaxWins: 5,
  /** Your set after a lost match: tilt turned into gains. */
  tilt: 5,
  quota: 8,
  /** Every rep of the set was clean. */
  flawless: 4,
  /** Under half the set, or the ready check ended early. */
  shortSet: -12,
  /** Skipped: a little more than trying and falling short, so trying is always the better call. */
  skippedSet: -15,
  missedDay: -25
} as const

export type GymEventKind = 'win' | 'loss' | 'decay' | 'unranked'

export interface GymEvent {
  at: number
  kind: GymEventKind
  /** What moved the SR, in order. Labels are short: they sit on chips. */
  parts: Array<{ label: string; sr: number }>
  delta: number
  srBefore: number
  srAfter: number
  placement: boolean
  /** The ready check this came from (null for a missed day). */
  sessionId: string | null
  /** Demotion protection caught this loss. */
  shielded: boolean
}

export interface GymRank {
  sr: number
  tier: OwTier
  /** 5 (lowest) to 1 (highest), like Overwatch. */
  division: number
  placed: boolean
  placementsLeft: number
  /** SR into this division and SR to the next one (0 at the very top). */
  intoDivision: number
  toNext: number
  /** Demotion protection is ready: the next loss that would drop you a division stops at the line instead. */
  shield: boolean
  /** Ranked wins in a row right now. */
  winStreak: number
  peakSr: number
  /** Newest last; at most the last 60. */
  events: GymEvent[]
}

export function rankFromSr(sr: number): { tier: OwTier; division: number } {
  const v = Math.max(0, Math.min(OW_TIERS.length * 5 - 1, Math.floor(sr / DIVISION_SR)))
  return { tier: OW_TIERS[Math.floor(v / 5)]!, division: 5 - (v % 5) }
}

export function formatGymRank(r: { tier: OwTier; division: number }): string {
  return `${TIER_NAME[r.tier]} ${r.division}`
}

interface Ev { at: number; record: SessionRecord | null }

/** Replays every ranked match and missed day, oldest first. */
export function gymRank(records: readonly SessionRecord[], now: number, quota: number): GymRank {
  const progress = progressState(records, now, quota)
  const evs: Ev[] = records.filter((r) => r.completedAt <= now).map((r) => ({ at: r.completedAt, record: r }))
  for (const d of progress.days) {
    if (!d.missed || d.frozen) continue
    const [y, m, day] = d.key.split('-').map(Number) as [number, number, number]
    // A missed day lands at the end of that day.
    evs.push({ at: new Date(y, m - 1, day + 1).getTime() - 1, record: null })
  }
  evs.sort((a, b) => a.at - b.at)

  let sr = PLACEMENT_START_SR
  let played = 0
  let shield = true
  let winStreak = 0
  let peakSr = 0
  const repsByDay = new Map<string, number>()
  const events: GymEvent[] = []

  for (const e of evs) {
    const placement = played < PLACEMENT_MATCHES
    const parts: GymEvent['parts'] = []
    let kind: GymEventKind
    const skipped = e.record !== null && isSkipped(e.record.move)
    if (!e.record) {
      kind = 'decay'
      parts.push({ label: 'Missed day', sr: SR.missedDay })
      winStreak = 0
    } else {
      const r = e.record
      const key = localDayKey(r.completedAt)
      const before = repsByDay.get(key) ?? 0
      repsByDay.set(key, before + r.move.cameraCounted)
      if (r.move.override && !skipped) {
        events.push({ at: e.at, kind: 'unranked', parts: [{ label: 'Override: unranked', sr: 0 }], delta: 0, srBefore: sr, srAfter: sr, placement, sessionId: r.id, shielded: false })
        continue
      }
      const ratio = r.move.cameraCounted / Math.max(1, r.move.target)
      if (skipped) {
        kind = 'loss'
        parts.push({ label: 'Skipped set', sr: SR.skippedSet })
        winStreak = 0
      } else if (r.status === 'ended_early' || ratio < 0.5) {
        kind = 'loss'
        parts.push({ label: r.status === 'ended_early' ? 'Ended early' : 'Short set', sr: SR.shortSet })
        winStreak = 0
      } else {
        kind = 'win'
        const size = Math.min(1, r.move.target / RANKED_SET_REPS)
        const set = Math.round(SR.fullSet * size * Math.min(1, ratio))
        parts.push({ label: size < 1 ? 'Small set' : ratio >= 1 ? 'Full set' : `${Math.round(ratio * 100)}% of the set`, sr: set })
        const extra = Math.round(SR.fullSet * size * (Math.min(1.5, ratio) - 1))
        if (extra > 0) parts.push({ label: 'Extra reps', sr: extra })
        // Earned with the study timer of older versions. Kept, so nobody's rank moves because the timer went.
        const f = r.focus
        if (f.targetMs > 0 && !f.endedEarly && f.measuredMs >= f.targetMs * 0.95) parts.push({ label: 'Full focus', sr: SR.fullFocus })
        if (winStreak > 0) parts.push({ label: `${winStreak + 1} in a row`, sr: Math.round(Math.min(winStreak, SR.streakMaxWins) * SR.streakPerWin * size) })
        if (r.matches.some((m) => m.result === 'loss')) parts.push({ label: 'Tilt into gains', sr: Math.round(SR.tilt * size) })
        if (isFlawless(r.move)) parts.push({ label: 'Flawless', sr: Math.max(1, Math.round(SR.flawless * size)) })
        if (before < quota && before + r.move.cameraCounted >= quota) parts.push({ label: 'Daily quota', sr: SR.quota })
        winStreak++
      }
      // A skip is not a placement match: it costs SR, and the placement is still there to play.
      if (!skipped) played++
    }
    let delta = parts.reduce((s, p) => s + p.sr, 0) * (placement && kind !== 'decay' && !skipped ? PLACEMENT_MULTIPLIER : 1)
    let shielded = false
    const floor = Math.floor(sr / DIVISION_SR) * DIVISION_SR
    if (!placement && delta < 0 && sr + delta < floor && floor > 0) {
      // Protection is for bad days, not for skipping.
      if (shield && !skipped) {
        shield = false
        shielded = true
        parts.push({ label: 'Demotion protection', sr: floor - (sr + delta) })
        delta = floor - sr
      }
    }
    if (kind === 'win') shield = true
    const srBefore = sr
    sr = Math.max(0, sr + delta)
    if (!placement || played >= PLACEMENT_MATCHES) peakSr = Math.max(peakSr, sr)
    events.push({ at: e.at, kind, parts, delta: sr - srBefore, srBefore, srAfter: sr, placement: placement && !skipped, sessionId: e.record?.id ?? null, shielded })
  }

  const placed = played >= PLACEMENT_MATCHES
  const { tier, division } = rankFromSr(sr)
  const atTop = sr >= TOP_SR
  return {
    sr, tier, division, placed,
    placementsLeft: Math.max(0, PLACEMENT_MATCHES - played),
    intoDivision: atTop ? sr - TOP_SR : sr % DIVISION_SR,
    toNext: atTop ? 0 : DIVISION_SR - (sr % DIVISION_SR),
    shield, winStreak, peakSr,
    events: events.slice(-60)
  }
}

export type GymMoment =
  | { kind: 'placed' | 'tier_up' | 'promoted' | 'demoted'; title: string }
  | null

/** The moment worth showing when one ready check moved you: placement done, a new tier, a new division, or a drop. */
export function gymMoment(before: GymRank, after: GymRank): GymMoment {
  const title = formatGymRank(after)
  if (!after.placed) return null
  if (!before.placed) return { kind: 'placed', title }
  const d = rankValue(after) - rankValue(before)
  if (d < 0) return { kind: 'demoted', title }
  if (d === 0) return null
  return { kind: after.tier !== before.tier ? 'tier_up' : 'promoted', title }
}

/** A rough count of full sets to cover `sr`: what one good ready check is worth once placed. */
export function setsFor(sr: number): number {
  return Math.max(1, Math.ceil(sr / SR.fullSet))
}

/** The line under the emblem: always the next thing to do, never a scolding. */
export function gymLine(g: GymRank, unit = 'reps'): string {
  if (!g.placed) {
    return g.placementsLeft === PLACEMENT_MATCHES
      ? `${PLACEMENT_MATCHES} placement ready checks and you get your gym rank. Full sets count double.`
      : `${g.placementsLeft} placement${g.placementsLeft === 1 ? '' : 's'} left. Full sets count double.`
  }
  if (g.toNext === 0) return `Champion 1 in the gym. ${g.sr - TOP_SR} SR past the top. Keep the belt.`
  const next = rankFromSr(g.sr + g.toNext)
  const sets = setsFor(g.toNext)
  const streak = g.winStreak >= 2 ? ` ${g.winStreak} wins in a row: streak bonus is on.` : ''
  return `${g.toNext} SR to ${formatGymRank(next)}, about ${sets} full set${sets === 1 ? '' : 's'} of ${unit}.${streak}`
}

/** Up to this many full sets, the rivalry line counts the whole gap. */
export const RIVALRY_CLOSE_SETS = 10

/** The rivalry between your aim and your body. `ow` is your Overwatch peak this season. */
export function rivalryLine(g: GymRank, ow: { tier: OwTier; division: number } | null): string | null {
  if (!ow || !g.placed) return null
  const gap = rankValue(ow) - rankValue(g)
  const owName = formatGymRank(ow)
  const gymName = formatGymRank(g)
  if (gap === 0) return `Dead even: ${gymName} in game and in the gym.`
  if (gap > 0) {
    const sets = setsFor(rankValue(ow) * DIVISION_SR - g.sr)
    if (sets <= RIVALRY_CLOSE_SETS) return `Overwatch says ${owName}. The gym says ${gymName}. About ${sets} full set${sets === 1 ? '' : 's'} to catch up.`
    // A long way behind: name the next stop, not the whole climb.
    return `Overwatch says ${owName}. The gym says ${gymName}. Next stop on the way up: ${formatGymRank(rankFromSr(g.sr + g.toNext))}, ${g.toNext} SR away.`
  }
  return `Your body is ahead of your aim: gym ${gymName}, Overwatch ${owName}. Go climb.`
}
