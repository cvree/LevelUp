import { describe, expect, it } from 'vitest'
import { quotaNudge, type ProgressState } from '@readyup/session'

const p = (over: Partial<ProgressState> & { reps?: number; quota?: number }): ProgressState => {
  const quota = over.quota ?? 30
  const reps = over.reps ?? 0
  return {
    quota, today: { reps, remaining: Math.max(0, quota - reps), met: reps >= quota, percent: Math.min(1, reps / quota) },
    streak: 0, streakAtRisk: false, freezes: 0, xp: 0, level: 1, xpIntoLevel: 0, xpForNextLevel: 60, days: [], ...over
  }
}

describe('evening quota nudge', () => {
  it('stays quiet once the quota is met', () => {
    expect(quotaNudge(p({ reps: 30 }))).toBeNull()
  })
  it('names the streak at risk and exactly what is left', () => {
    expect(quotaNudge(p({ reps: 12, streak: 5 }))).toEqual({ title: '5-day streak on the line', body: '18 reps left today. Your fighter is getting nervous. One set saves it.' })
  })
  it('mentions a held freeze without pushing', () => {
    expect(quotaNudge(p({ reps: 29, streak: 3, freezes: 1 }))?.title).toBe('1 rep to keep the streak')
  })
  it('has a gentle line for a fresh start', () => {
    expect(quotaNudge(p({}))?.title).toBe('Your fighter misses you')
    expect(quotaNudge(p({ reps: 20 }))?.title).toBe('So close: 10 reps left')
  })
})
