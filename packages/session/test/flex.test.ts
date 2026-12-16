import { describe, expect, it } from 'vitest'
import { FLEX_EARLIEST_HOUR, FLEX_LATEST_HOUR, FLEX_WINDOW_MS, flexIsLate, flexOpensAt, flexStatus } from '@readyup/session'

const day = (d: number, h = 0, m = 0): number => new Date(2026, 11, d, h, m).getTime()

describe('flex check timing', () => {
  it('opens once a day between 11:00 and 20:00, different days at different times', () => {
    const times = new Set<number>()
    for (let d = 1; d <= 20; d++) {
      const o = new Date(flexOpensAt(day(d, 9), 1234))
      expect(o.getDate()).toBe(d)
      expect(o.getHours()).toBeGreaterThanOrEqual(FLEX_EARLIEST_HOUR)
      expect(o.getHours()).toBeLessThan(FLEX_LATEST_HOUR)
      times.add(o.getHours() * 60 + o.getMinutes())
    }
    expect(times.size).toBeGreaterThan(10)
  })

  it('is the same time all day, and differs between installs', () => {
    expect(flexOpensAt(day(5, 1), 7)).toBe(flexOpensAt(day(5, 23), 7))
    const a = [1, 2, 3, 4, 5].map((d) => flexOpensAt(day(d), 7))
    const b = [1, 2, 3, 4, 5].map((d) => flexOpensAt(day(d), 99))
    expect(a).not.toEqual(b)
  })

  it('walks waiting → open → late, and done once a shot is saved today', () => {
    const opens = flexOpensAt(day(3), 42)
    expect(flexStatus(opens - 1, 42, []).phase).toBe('waiting')
    const open = flexStatus(opens + 30_000, 42, [])
    expect(open.phase).toBe('open')
    expect(open.remainingMs).toBe(FLEX_WINDOW_MS - 30_000)
    expect(flexStatus(opens + FLEX_WINDOW_MS, 42, []).phase).toBe('late')
    expect(flexStatus(opens + 5000, 42, [opens + 1000]).phase).toBe('done')
    // Yesterday's shot doesn't count for today.
    expect(flexStatus(opens + 5000, 42, [opens - 86_400_000]).phase).toBe('open')
  })

  it('marks shots after the window as late', () => {
    const opens = flexOpensAt(day(8), 5)
    expect(flexIsLate(opens + 60_000, 5)).toBe(false)
    expect(flexIsLate(opens + FLEX_WINDOW_MS + 1, 5)).toBe(true)
  })
})
