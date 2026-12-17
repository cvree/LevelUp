import { describe, expect, it } from 'vitest'
import { FLEX_SHOTS, flexDueAt, flexPlan, flexShot, isFlexShotId } from '@readyup/session'

const day = (d: number, h = 0, m = 0): number => new Date(2026, 11, d, h, m).getTime()

describe('flex check plan', () => {
  it('asks for a specific shot, the same one all day', () => {
    const morning = flexPlan(day(5, 1), 7, [])
    const night = flexPlan(day(5, 23), 7, [])
    expect(morning).toEqual(night)
    expect(FLEX_SHOTS).toContain(morning.shot)
  })

  it('varies the shot and the slot across days, and between installs', () => {
    const plans = Array.from({ length: 40 }, (_, i) => flexPlan(day(1) + i * 86_400_000, 1234, []))
    expect(new Set(plans.map((p) => p.shot.id)).size).toBeGreaterThanOrEqual(4)
    const slots = plans.map((p) => p.slot)
    expect(slots).toContain('before')
    expect(slots).toContain('after')
    const a = [1, 2, 3, 4, 5, 6].map((d) => flexPlan(day(d), 7, []).shot.id)
    const b = [1, 2, 3, 4, 5, 6].map((d) => flexPlan(day(d), 99, []).shot.id)
    expect(a).not.toEqual(b)
  })

  it('is due only at its slot, and not once today is done', () => {
    const plan = flexPlan(day(3, 12), 42, [])
    const other = plan.slot === 'before' ? 'after' : 'before'
    expect(flexDueAt(plan, plan.slot)).toBe(true)
    expect(flexDueAt(plan, other)).toBe(false)
    const done = flexPlan(day(3, 12), 42, [day(3, 9)])
    expect(done.done).toBe(true)
    expect(flexDueAt(done, done.slot)).toBe(false)
    // Yesterday's shot doesn't count for today.
    expect(flexPlan(day(3, 12), 42, [day(2, 20)]).done).toBe(false)
  })

  it('knows its shot ids', () => {
    expect(isFlexShotId('bicep')).toBe(true)
    expect(isFlexShotId('selfie')).toBe(false)
    expect(flexShot('face')?.name).toBe('Face check')
    expect(flexShot(undefined)).toBeNull()
  })
})
