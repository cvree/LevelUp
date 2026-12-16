import { describe, expect, it } from 'vitest'
import {
  MAX_FREEZES, XP_MISSED_QUOTA, fighterState, levelFromXp, progressState, sessionXp, xpForLevel, type SessionRecord
} from '@readyup/session'

const DAY = 86_400_000
const D0 = new Date(2026, 11, 1, 12).getTime()

function rec(dayOffset: number, cameraCounted: number, focusMinutes = 0, exerciseId = 'squat'): SessionRecord {
  const at = D0 + dayOffset * DAY
  return {
    id: `r${dayOffset}-${cameraCounted}-${focusMinutes}`, startedAt: at - 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId, reps: 10, gameId: null }, task: '',
    focus: { measuredMs: focusMinutes * 60_000, targetMs: 25 * 60_000, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId, target: 10, cameraCounted, corrections: [], override: null, completedAt: at },
    launches: [], matches: []
  }
}

describe('levels', () => {
  it('need more XP each time', () => {
    expect([1, 2, 3, 4].map(xpForLevel)).toEqual([0, 60, 180, 360])
    expect(levelFromXp(0)).toBe(1)
    expect(levelFromXp(59)).toBe(1)
    expect(levelFromXp(60)).toBe(2)
    expect(levelFromXp(400)).toBe(4)
  })
})

describe('daily quota (camera-counted)', () => {
  it('counts reps from every session today toward the quota', () => {
    const p = progressState([rec(0, 12), rec(0, 10, 0, 'push_up')], D0, 30)
    expect(p.today).toEqual({ reps: 22, remaining: 8, met: false, percent: 22 / 30 })
    expect(progressState([rec(0, 12), rec(0, 20)], D0, 30).today.met).toBe(true)
  })

  it('corrections and overrides never count toward it', () => {
    const r = rec(0, 5)
    r.move.corrections = [{ t: D0, delta: 1, cameraCountAtTime: 5 }]
    r.move.override = { at: D0, reason: 'camera', choice: 'self_report', selfReported: 30 }
    expect(progressState([r], D0, 30).today.reps).toBe(5)
  })
})

describe('streaks', () => {
  it('grow one day at a time, and today counts once the quota is met', () => {
    const h = [rec(0, 30), rec(1, 30), rec(2, 30)]
    expect(progressState(h, D0 + 2 * DAY, 30).streak).toBe(3)
    const p = progressState(h.slice(0, 2), D0 + 2 * DAY, 30)
    expect(p.streak).toBe(2)
    expect(p.streakAtRisk).toBe(true)
  })

  it('a missed day breaks the streak and costs XP', () => {
    const p = progressState([rec(0, 30), rec(2, 30)], D0 + 2 * DAY, 30)
    expect(p.streak).toBe(1)
    expect(p.days[1]).toMatchObject({ missed: true, frozen: false, xpDelta: -XP_MISSED_QUOTA })
  })

  it('doing double your quota earns a freeze that saves the streak once', () => {
    const p = progressState([rec(0, 60), rec(2, 30)], D0 + 2 * DAY, 30)
    expect(p.days[1]).toMatchObject({ missed: true, frozen: true })
    expect(p.streak).toBe(2)
    expect(p.freezes).toBe(0)
  })

  it('holds at most two freezes', () => {
    expect(progressState([rec(0, 60), rec(1, 60), rec(2, 60)], D0 + 2 * DAY, 30).freezes).toBe(MAX_FREEZES)
  })
})

describe('XP: you can lose levels', () => {
  it('earns XP for reps, focus, the quota and the streak', () => {
    const p = progressState([rec(0, 30, 25)], D0, 30)
    // 30 reps × 2 + 25 min + 25 quota bonus + 1-day streak × 5
    expect(p.xp).toBe(60 + 25 + 25 + 5)
    expect(p.level).toBe(2)
  })

  it('missed quotas drain XP and can drop a level, but never below zero', () => {
    const start = progressState([rec(0, 30, 25)], D0, 30)
    const later = progressState([rec(0, 30, 25)], D0 + 4 * DAY, 30)
    expect(later.xp).toBe(Math.max(0, start.xp - 3 * XP_MISSED_QUOTA))
    expect(later.level).toBeLessThan(start.level)
    expect(progressState([rec(0, 1)], D0 + 30 * DAY, 30).xp).toBe(0)
  })

  it('a single session earns XP for its own reps and focus', () => {
    expect(sessionXp(rec(0, 10, 25))).toBe(45)
  })
})

describe('the fighter fades on missed quotas', () => {
  it('a day short of the quota fades it; a frozen day does not', () => {
    const h = [rec(0, 1000), rec(1, 5), rec(2, 5)]
    const p = progressState(h, D0 + 3 * DAY, 30)
    const missed = new Set(p.days.filter((d) => d.missed && !d.frozen).map((d) => d.key))
    expect(p.days[1]).toMatchObject({ missed: true, frozen: true })
    expect([...missed]).toEqual([p.days[2]!.key])
    expect(fighterState(h, D0 + 3 * DAY, missed).faded).toBe(true)
    expect(fighterState(h, D0 + 3 * DAY, new Set()).faded).toBe(false)
  })
})
