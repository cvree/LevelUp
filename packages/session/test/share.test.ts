import { describe, expect, it } from 'vitest'
import { shareCardFor, type SessionRecord } from '@readyup/session'

const DAY = 86_400_000
const D0 = new Date(2026, 11, 1, 12).getTime()

function rec(dayOffset: number, cameraCounted: number, id = `r${dayOffset}-${cameraCounted}`, focusMinutes = 25): SessionRecord {
  const at = D0 + dayOffset * DAY
  return {
    id, startedAt: at - 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId: 'squat', reps: 10, gameId: null }, task: '',
    focus: { measuredMs: focusMinutes * 60_000, targetMs: 25 * 60_000, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId: 'squat', target: 10, cameraCounted, corrections: [], override: null, completedAt: at },
    launches: [], matches: []
  }
}

describe('share cards', () => {
  it('lead with a level up when the session pushed you over', () => {
    // 10 reps + 25 min = 45 XP (level 1); the next set adds 20 + 25 → level 2 (60 XP).
    const h = [rec(0, 10, 'a'), rec(0, 10, 'b')]
    const c = shareCardFor(h, D0, 100, 'b')
    expect(c.kind).toBe('level_up')
    expect(c.tag).toBe('LEVEL UP')
    expect(c.badge).toEqual({ value: '2', label: 'Level' })
  })

  it('celebrate a streak milestone on the day it is reached', () => {
    const h = [rec(0, 30, 'a', 0), rec(1, 30, 'b', 0), rec(2, 30, 'last', 0)]
    const c = shareCardFor(h, D0 + 2 * DAY, 30, 'last')
    expect(c.kind).toBe('streak')
    expect(c.badge.value).toBe('3')
  })

  it('say the quota is smashed when this session met it', () => {
    const h = [rec(0, 700, 'big', 0), rec(1, 10, 'a', 0), rec(1, 25, 'b', 0)]
    const c = shareCardFor(h, D0 + DAY, 30, 'b')
    expect(c.kind).toBe('quota')
    expect(c.tag).toBe('SMASHED')
  })

  it('fall back to a ready-check card, and a profile card with no session', () => {
    const h = [rec(0, 1000, 'big', 0), rec(0, 5, 'small', 0)]
    expect(shareCardFor(h, D0, 30, 'small').kind).toBe('session')
    const p = shareCardFor(h, D0, 30)
    expect(p.kind).toBe('profile')
    expect(p.tag).not.toMatch(/\d/)
  })

  it('only count camera-counted reps, never overrides', () => {
    const r = rec(0, 2, 'o', 0)
    r.move.override = { at: D0, reason: 'camera', choice: 'self_report', selfReported: 500 }
    const c = shareCardFor([r], D0, 30, 'o')
    expect(c.badge.value).toBe('2')
    expect(c.kind).toBe('session')
  })
})
