import { describe, expect, it } from 'vitest'
import { MoveSchema, NO_RUN, cleanStep, cleanStreak, gymRank, isFlawless, owedWithChallenge, type CleanRun, type SessionRecord } from '@readyup/session'

const T = new Date(2026, 11, 20, 12).getTime()
const rec = (i: number, reps: number, clean?: CleanRun, target = 10): SessionRecord => ({
  id: `r${i}`, startedAt: T + i * 60_000, completedAt: T + i * 60_000, status: 'ready', routine: { focusMinutes: 25, exerciseId: 'push_up', reps: target, gameId: null }, task: '',
  focus: { measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false }, taskResult: null,
  move: { exerciseId: 'push_up', target, cameraCounted: reps, corrections: [], override: null, completedAt: T, ...(clean ? { clean } : {}) }, launches: [], matches: []
})
const ok = { outcome: 'counted', reason: 'counted' }
const low = { outcome: 'rejected', reason: 'not_deep_enough' }
const lost = { outcome: 'voided', reason: 'tracking_lost' }
const run = (...es: Array<{ outcome: string; reason: string }>): CleanRun => es.reduce(cleanStep, NO_RUN)

describe('clean streak', () => {
  it('only your form breaks it: not warm-up, not the camera', () => {
    expect(run(low, ok, ok, lost, ok)).toEqual({ missed: 0, head: 3, tail: 3, best: 3 })
    expect(run(ok, ok, low, ok)).toEqual({ missed: 1, head: 2, tail: 1, best: 2 })
  })

  it('carries from set to set, banks the best, and starts over after a miss', () => {
    const a = rec(1, 10, { missed: 0, head: 10, tail: 10, best: 10 })
    const b = rec(2, 10, { missed: 1, head: 4, tail: 6, best: 6 })
    expect(cleanStreak([a])).toEqual({ now: 10, best: 10 })
    expect(cleanStreak([b, a])).toEqual({ now: 6, best: 14 })
    expect(cleanStreak([a], run(ok, ok))).toEqual({ now: 12, best: 12 })
    // A set from before clean streaks says nothing either way.
    expect(cleanStreak([a, rec(3, 10)])).toEqual({ now: 10, best: 10 })
  })

  it('a flawless full set earns a little SR, and older records still load without the field', () => {
    const f = rec(1, 10, { missed: 0, head: 10, tail: 10, best: 10 })
    expect(isFlawless(f.move)).toBe(true)
    expect(isFlawless(rec(1, 10).move)).toBe(false)
    expect(gymRank([f], T + 3_600_000, 1000).events[0]!.parts).toContainEqual({ label: 'Flawless', sr: 4 })
    expect(MoveSchema.parse(rec(1, 10).move).clean).toBeUndefined()
  })
})

describe('a challenge on top of an owed set', () => {
  const head = { id: 'c', viewer: 'v', exerciseId: 'squat', reps: 5, at: T } as unknown as Parameters<typeof owedWithChallenge>[1]
  it("picks the exercise and can raise the count, never lower it", () => {
    expect(owedWithChallenge({ exerciseId: 'push_up', reps: 15 }, head)).toEqual({ exerciseId: 'squat', reps: 15 })
    expect(owedWithChallenge({ exerciseId: 'push_up', reps: 3 }, head)).toEqual({ exerciseId: 'squat', reps: 5 })
    expect(owedWithChallenge({ exerciseId: 'push_up', reps: 15 }, undefined)).toEqual({ exerciseId: 'push_up', reps: 15 })
  })
})
