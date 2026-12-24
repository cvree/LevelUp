import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ROUTINE, ActiveSessionSchema, answerTask, applyOverride, elapsedMs, endFocus, finishTimer, formatClock, isDone, markReady,
  moveComplete, moveTotal, newSession, skipSet, pauseTimer, recoverSession, remainingMs, resumeTimer, startTimer, toRecord, weekTotals, activityWeeks, careerTotals, homeLead,
  type SessionRecord
} from '@readyup/session'

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 14, 9, 0, 0)

describe('focus timer (measured time)', () => {
  it('counts running time and stops at the target', () => {
    const s = startTimer(25 * MIN, T0)
    expect(elapsedMs(s, T0 + 10 * MIN)).toBe(10 * MIN)
    expect(remainingMs(s, T0 + 10 * MIN)).toBe(15 * MIN)
    expect(elapsedMs(s, T0 + 40 * MIN)).toBe(25 * MIN)
    expect(isDone(s, T0 + 25 * MIN)).toBe(true)
  })
  it('excludes paused time and records each pause', () => {
    let s = startTimer(25 * MIN, T0)
    s = pauseTimer(s, T0 + 5 * MIN)
    expect(elapsedMs(s, T0 + 20 * MIN)).toBe(5 * MIN)
    s = resumeTimer(s, T0 + 20 * MIN)
    expect(elapsedMs(s, T0 + 30 * MIN)).toBe(15 * MIN)
    expect(s.pauses).toEqual([{ at: T0 + 5 * MIN, resumedAt: T0 + 20 * MIN, reason: 'user' }])
  })
  it('treats system sleep as a pause', () => {
    let s = startTimer(25 * MIN, T0)
    s = pauseTimer(s, T0 + 3 * MIN, 'sleep')
    expect(elapsedMs(s, T0 + 9 * 60 * MIN)).toBe(3 * MIN)
    expect(s.pauses[0]?.reason).toBe('sleep')
  })
  it('pause and resume are idempotent', () => {
    const s = pauseTimer(pauseTimer(startTimer(MIN, T0), T0 + 1000), T0 + 2000)
    expect(s.pauses).toHaveLength(1)
    expect(resumeTimer(resumeTimer(s, T0 + 3000), T0 + 4000).pauses[0]?.resumedAt).toBe(T0 + 3000)
  })
  it('ending early records only the measured time', () => {
    const s = finishTimer(startTimer(25 * MIN, T0), T0 + 12 * MIN, true)
    expect(s.accumulatedMs).toBe(12 * MIN)
    expect(s.endedEarly).toBe(true)
    expect(elapsedMs(s, T0 + 60 * MIN)).toBe(12 * MIN)
  })
  it('formats the clock', () => {
    expect(formatClock(25 * MIN)).toBe('25:00')
    expect(formatClock(61_001)).toBe('01:02')
    expect(formatClock(0)).toBe('00:00')
    expect(formatClock(95 * MIN)).toBe('1:35:00')
  })
})

describe('session flow', () => {
  const routine = { ...DEFAULT_ROUTINE, gameId: 'g1' }
  it('runs focus → review → move → ready; only camera-counted reps finish a set', () => {
    let s = newSession(routine, '  Chapter 4  ', T0, 'id1')
    expect(s.task).toBe('Chapter 4')
    s = endFocus(s, T0 + 25 * MIN, false)
    expect(s.phase).toBe('review')
    s = answerTask(s, 'partly')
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
    expect(rec.focus.measuredMs).toBe(25 * MIN)
    expect(rec.taskResult).toBe('partly')
    expect(ActiveSessionSchema.safeParse(s).success).toBe(true)
  })
  it('skipping a set finishes Move with no reps claimed and nothing typed', () => {
    let s = answerTask(endFocus(newSession(routine, 'x', T0, 'id2'), T0 + MIN, false), 'done')
    s = skipSet(s, T0 + 2 * MIN)
    expect(moveComplete(s.move)).toBe(true)
    expect(s.move.cameraCounted).toBe(0)
    expect(s.move.override).toMatchObject({ choice: 'skip', selfReported: null })
  })
  it('an override saved by an older version still reads, without adding to the camera count', () => {
    let s = answerTask(endFocus(newSession(routine, 'x', T0, 'id2'), T0 + MIN, false), 'done')
    s = applyOverride(s, { at: T0 + 2 * MIN, reason: 'injury', choice: 'self_report', selfReported: 10 })
    expect(moveComplete(s.move)).toBe(true)
    expect(s.move.cameraCounted).toBe(0)
    expect(toRecord(markReady(s, T0 + 3 * MIN), 'ready', T0 + 3 * MIN).move.override?.selfReported).toBe(10)
  })
  it('after a crash, only time up to the last snapshot is measured, and the timer is paused', () => {
    const s = { ...newSession(routine, 'x', T0, 'id3'), savedAt: T0 + 7 * MIN }
    const r = recoverSession(s)
    expect(r.focus.runningSince).toBeNull()
    expect(elapsedMs(r.focus, T0 + 60 * MIN)).toBe(7 * MIN)
    expect(r.focus.pauses.at(-1)?.reason).toBe('crash')
  })
})

describe('weekly stats', () => {
  const rec = (daysAgo: number, over: Partial<SessionRecord> = {}): SessionRecord => ({
    ...toRecord(markReady(answerTask(endFocus(newSession(DEFAULT_ROUTINE, 't', T0, `r${daysAgo}`), T0 + 25 * MIN, false), 'done'), T0), 'ready', T0 - daysAgo * 86_400_000),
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
    const r = toRecord(markReady(answerTask(endFocus(newSession(DEFAULT_ROUTINE, 't', T0, `h${t}-${reps}`), T0 + 25 * MIN, false), 'done'), T0), 'ready', t)
    return { ...r, move: { ...r.move, cameraCounted: reps }, ...over }
  }
  const setOnly = { focus: { measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false } }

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
  it('Home leads with the set once your last three sessions had no focus block, and one focus session brings focus back', () => {
    const sets = [1, 2, 3].map((k) => at(T0 + k, 10, setOnly))
    expect(homeLead([])).toBe('focus')
    expect(homeLead(sets.slice(0, 2))).toBe('focus')
    expect(homeLead([at(T0, 10), ...sets])).toBe('set')
    expect(homeLead([...sets, at(T0 + 9, 10)])).toBe('focus')
  })
})
