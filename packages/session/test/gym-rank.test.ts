import { beforeEach, describe, expect, it } from 'vitest'
import {
  PLACEMENT_MATCHES, PLACEMENT_START_SR, SR, TOP_SR, gymLine, gymMoment, gymRank, rankFromSr, rivalryLine, type SessionRecord
} from '@readyup/session'

const DAY = 86_400_000
const D0 = new Date(2026, 11, 1, 12).getTime()
let n = 0
beforeEach(() => { n = 0 })
/** Later the same day as D0. */
const NOW = D0 + 6 * 3_600_000

function rec(dayOffset: number, cameraCounted: number, o: { target?: number; focus?: boolean; ended?: boolean; override?: boolean; lost?: boolean; minute?: number } = {}): SessionRecord {
  const at = D0 + dayOffset * DAY + (o.minute ?? n++) * 60_000
  return {
    id: `r${n}-${dayOffset}`, startedAt: at - 60_000, completedAt: at, status: o.ended ? 'ended_early' : 'ready',
    routine: { focusMinutes: 25, exerciseId: 'squat', reps: 10, gameId: null }, task: '',
    focus: { measuredMs: o.focus ? 25 * 60_000 : 0, targetMs: o.focus ? 25 * 60_000 : 0, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId: 'squat', target: o.target ?? 10, cameraCounted, corrections: [], override: o.override ? { at, reason: 'camera', choice: 'self_report', selfReported: 10 } : null, completedAt: at },
    launches: [], matches: o.lost ? [{ at, result: 'loss', note: 'end screen' }] : []
  }
}

/** Five full sets on day 0 (quota 1000 so the quota bonus stays out of the way). */
function placed(): SessionRecord[] {
  return Array.from({ length: PLACEMENT_MATCHES }, () => rec(0, 10))
}

describe('rank from SR', () => {
  it('runs Bronze 5 to Champion 1, 100 SR a division', () => {
    expect(rankFromSr(0)).toEqual({ tier: 'bronze', division: 5 })
    expect(rankFromSr(499)).toEqual({ tier: 'bronze', division: 1 })
    expect(rankFromSr(500)).toEqual({ tier: 'silver', division: 5 })
    expect(rankFromSr(TOP_SR)).toEqual({ tier: 'champion', division: 1 })
    expect(rankFromSr(99_999)).toEqual({ tier: 'champion', division: 1 })
  })
})

describe('placements', () => {
  it('start hidden at Silver 5 and count double', () => {
    const g = gymRank([rec(0, 10)], NOW, 1000)
    expect(g.placed).toBe(false)
    expect(g.placementsLeft).toBe(PLACEMENT_MATCHES - 1)
    expect(g.sr).toBe(PLACEMENT_START_SR + SR.fullSet * 2)
  })

  it('place you after five ready checks', () => {
    const g = gymRank(placed(), NOW, 1000)
    expect(g.placed).toBe(true)
    // 16, then 16+2, 16+4, 16+6, 16+8, all doubled.
    expect(g.sr).toBe(PLACEMENT_START_SR + 2 * (16 * 5 + 2 + 4 + 6 + 8))
    expect(g.peakSr).toBe(g.sr)
  })
})

describe('ranked matches', () => {
  it('a full set with full focus, a streak and the quota adds it all up', () => {
    const before = gymRank(placed(), NOW, 60)
    const g = gymRank([...placed(), rec(0, 10, { focus: true })], NOW, 60)
    const last = g.events.at(-1)!
    expect(last.kind).toBe('win')
    expect(last.parts.map((p) => p.label)).toEqual(['Full set', 'Full focus', '6 in a row', 'Daily quota'])
    expect(g.sr - before.sr).toBe(16 + 6 + 10 + 8)
  })

  it('extra reps pay up to half a set more', () => {
    const g = gymRank([...placed(), rec(0, 30)], NOW, 1000)
    expect(g.events.at(-1)!.parts.find((p) => p.label === 'Extra reps')!.sr).toBe(8)
  })

  it('a short set or an early end loses SR and the streak', () => {
    const g = gymRank([...placed(), rec(0, 4)], NOW, 1000)
    expect(g.events.at(-1)!.kind).toBe('loss')
    expect(g.winStreak).toBe(0)
    const e = gymRank([...placed(), rec(0, 10, { ended: true })], NOW, 1000)
    expect(e.events.at(-1)!.parts[0]!.label).toBe('Ended early')
  })

  it('an override is played unranked', () => {
    const before = gymRank(placed(), NOW, 1000)
    const g = gymRank([...placed(), rec(0, 0, { override: true })], NOW, 1000)
    expect(g.sr).toBe(before.sr)
    expect(g.events.at(-1)!.kind).toBe('unranked')
  })

  it('a skipped set costs SR and the streak, more than trying and falling short', () => {
    const set = placed()
    const skip = rec(0, 0)
    skip.move.override = { at: skip.completedAt, reason: 'other', choice: 'skip', selfReported: null, note: 'skipped' }
    const before = gymRank(set, NOW, 1000)
    const g = gymRank([...set, skip], NOW, 1000)
    expect(g.sr - before.sr).toBe(SR.skippedSet)
    expect(g.events.at(-1)!.kind).toBe('loss')
    expect(g.winStreak).toBe(0)
    expect(SR.skippedSet).toBeLessThan(SR.shortSet)
    // During placements it costs the same and doesn't use up a placement.
    const p = gymRank([skip], NOW, 1000)
    expect(p.placementsLeft).toBe(PLACEMENT_MATCHES)
    expect(p.sr).toBe(PLACEMENT_START_SR + SR.skippedSet)
  })

  it('tiny sets earn their share: ten 1-rep sets are nowhere near ten full ones', () => {
    const of = (reps: number): number => gymRank(Array.from({ length: 10 }, () => rec(0, reps, { target: reps })), NOW, 1000).sr - PLACEMENT_START_SR
    expect(of(1)).toBeLessThan(of(15) / 5)
    expect(of(8)).toBe(of(15))
    expect(gymRank([rec(0, 1, { target: 1 })], NOW, 1000).events[0]!.parts[0]!.label).toBe('Small set')
  })

  it('the set after a lost match earns the tilt bonus', () => {
    const g = gymRank([...placed(), rec(0, 10, { lost: true })], NOW, 1000)
    expect(g.events.at(-1)!.parts.some((p) => p.label === 'Tilt into gains')).toBe(true)
  })
})

describe('missed days and demotion protection', () => {
  it('a missed day costs SR, and the shield stops the first drop at the division line', () => {
    const base = gymRank(placed(), NOW, 26)
    // Quota 26: met on the third set (+16), never doubled, so no streak freezes. Placed at 716.
    // The first missed day would cross into Silver 4 (691): the shield holds the line at 700. Then 675, 650, 625, 600.
    const g = gymRank(placed(), NOW + 6 * DAY, 26)
    const decays = g.events.filter((e) => e.kind === 'decay')
    expect(decays).toHaveLength(5)
    expect(decays[0]!.shielded).toBe(true)
    expect(decays.slice(1).every((d) => !d.shielded)).toBe(true)
    expect(g.sr).toBe(600)
    expect(g.shield).toBe(false)
    expect(base.sr).toBe(716)
    // The next drop goes through.
    expect(gymRank(placed(), NOW + 7 * DAY, 26).sr).toBe(575)
  })

  it('a win recharges the shield', () => {
    const g = gymRank([...placed(), rec(6, 26)], NOW + 6 * DAY, 26)
    expect(g.shield).toBe(true)
  })
})

describe('moments and lines', () => {
  it('names placement, promotions, tier ups and drops', () => {
    const four = gymRank(placed().slice(0, 4), NOW, 1000)
    const five = gymRank(placed(), NOW, 1000)
    expect(gymMoment(four, five)).toEqual({ kind: 'placed', title: 'Silver 3' })
    const up = { ...five, tier: 'gold' as const, division: 5 }
    expect(gymMoment(five, up)!.kind).toBe('tier_up')
    expect(gymMoment(five, { ...five, division: 2 })!.kind).toBe('promoted')
    expect(gymMoment(five, { ...five, division: 4 })!.kind).toBe('demoted')
    expect(gymMoment(five, five)).toBeNull()
  })

  it('always says what to do next', () => {
    expect(gymLine(gymRank([], D0, 30))).toMatch(/5 placement ready checks/)
    expect(gymLine(gymRank(placed(), NOW, 1000))).toBe('100 SR to Silver 2, about 5 full sets of reps. 5 wins in a row: streak bonus is on.')
  })

  it('sets your aim against your body', () => {
    const g = gymRank(placed(), NOW, 1000)
    // 700 SR to Gold 3 is 32 full sets: too far to count, so it names the next stop.
    expect(rivalryLine(g, { tier: 'diamond', division: 4 })).toBe('Overwatch says Diamond 4. The gym says Silver 3. Next stop on the way up: Silver 2, 100 SR away.')
    expect(rivalryLine(g, { tier: 'silver', division: 1 })).toBe('Overwatch says Silver 1. The gym says Silver 3. About 10 full sets to catch up.')
    expect(rivalryLine(g, { tier: 'bronze', division: 2 })).toBe('Your body is ahead of your aim: gym Silver 3, Overwatch Bronze 2. Go climb.')
    expect(rivalryLine(g, { tier: 'silver', division: 3 })).toBe('Dead even: Silver 3 in game and in the gym.')
    expect(rivalryLine(g, null)).toBeNull()
  })
})
