import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ROUTINE, ActiveSessionSchema, activityWeeks, applyOverride, careerTotals, formatClock, isQuickSet, markReady, moveComplete, moveTotal,
  newSession, quickSet, recoverSession, skipSet, toRecord, weekTotals, type ActiveSession, type SessionRecord
} from '@readyup/session'

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 14, 9, 0, 0)

it('formats the clock', () => {
  expect(formatClock(25 * MIN)).toBe('25:00')
  expect(formatClock(61_001)).toBe('01:02')
  expect(formatClock(0)).toBe('00:00')
  expect(formatClock(95 * MIN)).toBe('1:35:00')
})

describe('session flow', () => {
  const routine = { ...DEFAULT_ROUTINE, gameId: 'g1' }
  it('runs move → ready; only camera-counted reps finish a set', () => {
    let s = newSession(routine, '  Before Overwatch 2  ', T0, 'id1')
    expect(s.task).toBe('Before Overwatch 2')
    expect(s.phase).toBe('move')
    // A hand correction kept from an older version adds nothing.
    s = { ...s, move: { ...s.move, cameraCounted: 9, corrections: [{ t: 1, delta: 1, cameraCountAtTime: 9 }] } }
    expect(moveTotal(s.move)).toBe(9)
    expect(moveComplete(s.move)).toBe(false)
    s = { ...s, move: { ...s.move, cameraCounted: 10 } }
    expect(moveComplete(s.move)).toBe(true)
    s = markReady(s, T0 + 30 * MIN)
    const rec = toRecord(s, 'ready', T0 + 30 * MIN)
    expect(rec.move.cameraCounted).toBe(10)
    expect(rec.move.corrections).toHaveLength(1)
    expect(rec.focus).toEqual({ measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false })
    expect(ActiveSessionSchema.safeParse(s).success).toBe(true)
  })
  it('skipping a set finishes Move with no reps claimed and nothing typed', () => {
    let s = newSession(routine, 'x', T0, 'id2')
    s = skipSet(s, T0 + 2 * MIN)
    expect(moveComplete(s.move)).toBe(true)
    expect(s.move.cameraCounted).toBe(0)
    expect(s.move.override).toMatchObject({ choice: 'skip', selfReported: null })
  })
  it('an override saved by an older version still reads, without adding to the camera count', () => {
    let s = newSession(routine, 'x', T0, 'id2')
    s = applyOverride(s, { at: T0 + 2 * MIN, reason: 'injury', choice: 'self_report', selfReported: 10 })
    expect(moveComplete(s.move)).toBe(true)
    expect(s.move.cameraCounted).toBe(0)
    expect(toRecord(markReady(s, T0 + 3 * MIN), 'ready', T0 + 3 * MIN).move.override?.selfReported).toBe(10)
  })
  it('a set before a game is a ready check; a set with no game to launch is not', () => {
    expect(isQuickSet(newSession(routine, 'x', T0, 'a'))).toBe(false)
    expect(isQuickSet(quickSet(routine, 'x', T0, 'b'))).toBe(true)
  })
  it('a session the old study timer saved opens at its set and keeps the minutes measured up to the last save', () => {
    const s = newSession(routine, 'x', T0, 'id3')
    const running: ActiveSession = { ...s, phase: 'focus', savedAt: T0 + 7 * MIN, focus: { ...s.focus, targetMs: 25 * MIN, runningSince: T0, endedAt: null } }
    const r = recoverSession(running)
    expect(r.phase).toBe('move')
    expect(r.focus).toMatchObject({ accumulatedMs: 7 * MIN, runningSince: null, endedAt: T0 + 7 * MIN, endedEarly: true })
    const review = recoverSession({ ...running, phase: 'review', focus: { ...running.focus, accumulatedMs: 25 * MIN, runningSince: null, endedAt: T0 + 25 * MIN } })
    expect(review).toMatchObject({ phase: 'move', focus: { accumulatedMs: 25 * MIN, endedEarly: false } })
    expect(recoverSession(s)).toBe(s)
  })
})

describe('weekly stats', () => {
  const rec = (daysAgo: number, over: Partial<SessionRecord> = {}): SessionRecord => ({
    ...toRecord(markReady(newSession(DEFAULT_ROUTINE, 't', T0, `r${daysAgo}`), T0), 'ready', T0 - daysAgo * 86_400_000),
    ...over
  })
  it('totals only camera-counted reps, and counts corrections and overrides separately', () => {
    const a = rec(1)
    a.move = { ...a.move, cameraCounted: 8, corrections: [{ t: 1, delta: 1, cameraCountAtTime: 8 }, { t: 2, delta: 1, cameraCountAtTime: 8 }] }
    const b = rec(2)
    b.move = { ...b.move, cameraCounted: 0, override: { at: 1, reason: 'camera', choice: 'self_report', selfReported: 10 } }
    b.launches = [{ at: 1, gameId: 'g', gameName: 'Overwatch 2', ok: true }]
    b.matches = [{ at: 2, result: 'win' }]
    const t = weekTotals([a, b, rec(12)], T0)
    expect(t.cameraReps).toEqual({ push_up: 8 })
    expect(t.corrections).toBe(2)
    expect(t.overrides).toBe(1)
    expect(t.gameSessions).toBe(1)
    expect(t.matchesLogged).toBe(1)
    expect(t.readyChecks).toBe(2)
  })
})

describe('quick set (set coach)', () => {
  it('goes straight to Move with no focus time recorded', async () => {
    const { quickSet, isQuickSet, toRecord, DEFAULT_ROUTINE } = await import('../src')
    const s = quickSet({ ...DEFAULT_ROUTINE, gameId: 'g' }, 'Set after VALORANT', 1000, 'q1')
    expect(s.phase).toBe('move')
    expect(isQuickSet(s)).toBe(true)
    expect(s.routine.gameId).toBeNull()
    const r = toRecord(s, 'ready', 2000)
    expect(r.focus).toEqual({ measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false })
    expect(r.matches).toEqual([])
  })
  it('a set after a read Defeat keeps the result in history, marked as read from the end screen', async () => {
    const { quickSet, toRecord, DEFAULT_ROUTINE, ActiveSessionSchema, SessionRecordSchema } = await import('../src')
    const s = quickSet({ ...DEFAULT_ROUTINE, reps: 15 }, 'Set after Overwatch 2', 1000, 'q2', { at: 900, result: 'loss', note: 'end screen' })
    expect(s.move.target).toBe(15)
    expect(ActiveSessionSchema.parse(s).match?.result).toBe('loss')
    const r = SessionRecordSchema.parse(toRecord(s, 'ready', 2000))
    expect(r.matches).toEqual([{ at: 900, result: 'loss', note: 'end screen' }])
  })
  it('an active session saved before match results existed still loads', async () => {
    const { quickSet, DEFAULT_ROUTINE, ActiveSessionSchema } = await import('../src')
    const old: Record<string, unknown> = { ...quickSet(DEFAULT_ROUTINE, 'x', 1, 'q3') }
    delete old.match
    const parsed = ActiveSessionSchema.parse(old)
    expect(parsed.match).toBeUndefined()
  })
})

describe('match history', () => {
  const at = (t: number, reps: number, over: Partial<SessionRecord> = {}): SessionRecord => {
    const r = toRecord(markReady(newSession(DEFAULT_ROUTINE, 't', T0, `h${t}-${reps}`), T0), 'ready', t)
    return { ...r, move: { ...r.move, cameraCounted: reps }, ...over }
  }

  it('lays out whole weeks from Monday, with today in the last one and the days after it marked', () => {
    const now = new Date(2026, 11, 24, 18).getTime() // a Thursday
    const weeks = activityWeeks([at(now, 30), at(new Date(2026, 11, 21, 9).getTime(), 14), at(new Date(2026, 11, 20, 9).getTime(), 60)], now, 30, 3)
    expect(weeks.map((w) => w.length)).toEqual([7, 7, 7])
    expect(weeks[2]!.map((d) => d.level)).toEqual([1, 0, 0, 3, 0, 0, 0])
    expect(weeks[2]!.map((d) => d.future)).toEqual([false, false, false, false, true, true, true])
    expect(weeks[2]![3]!.isToday).toBe(true)
    expect(weeks[1]![6]).toMatchObject({ key: '2026-12-20', reps: 60, level: 4 })
  })
  it('never repeats or drops a day across a clock change', () => {
    for (const now of [new Date(2026, 2, 31, 0, 30), new Date(2026, 10, 3, 23, 30)]) {
      const keys = activityWeeks([], now.getTime(), 30, 12).flat().map((d) => d.key)
      expect(new Set(keys).size).toBe(84)
    }
  })
  it('totals a career from camera-counted reps, and a skipped set is not a set', () => {
    const c = careerTotals([
      at(T0, 15, { matches: [{ at: T0, result: 'loss' }] }), at(T0, 8, { matches: [{ at: T0, result: 'win' }] }), at(T0 - 3 * 86_400_000, 20), at(T0, 0)
    ])
    expect(c).toMatchObject({ reps: 43, sets: 3, bestDay: 23, wins: 1, losses: 1 })
  })
})
