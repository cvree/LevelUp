import { describe, expect, it } from 'vitest'
import {
  RECAP_BEAT, RECAP_SCENES, RECAP_SECONDS, hookCount, isoWeek, recapCues, sceneAt, weeklyRecap, type SessionRecord
} from '@readyup/session'

const DAY = 86_400_000
// Friday 18 Dec 2026, noon local.
const NOW = new Date(2026, 11, 18, 12).getTime()

function rec(dayOffset: number, cameraCounted: number, opts: { focus?: number; exercise?: string; matches?: SessionRecord['matches']; corrections?: number } = {}): SessionRecord {
  const at = NOW + dayOffset * DAY
  const exerciseId = opts.exercise ?? 'push_up'
  return {
    id: `r${dayOffset}-${cameraCounted}-${Math.random()}`, startedAt: at - 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId, reps: 10, gameId: null }, task: '',
    focus: { measuredMs: (opts.focus ?? 25) * 60_000, targetMs: 25 * 60_000, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: {
      exerciseId, target: 10, cameraCounted, override: null, completedAt: at,
      corrections: Array.from({ length: opts.corrections ?? 0 }, () => ({ t: at, delta: 1 as const, cameraCountAtTime: 0 }))
    },
    launches: [], matches: opts.matches ?? []
  } as SessionRecord
}

describe('weekly recap: timing', () => {
  it('is exactly 10 seconds, five scenes back to back, each starting on a beat', () => {
    expect(RECAP_SECONDS).toBe(10)
    expect(RECAP_SCENES[0]!.start).toBe(0)
    expect(RECAP_SCENES.at(-1)!.end).toBe(10)
    RECAP_SCENES.forEach((s, i) => {
      if (i > 0) expect(s.start).toBe(RECAP_SCENES[i - 1]!.end)
      expect((s.start / RECAP_BEAT) % 1).toBe(0)
    })
  })

  it('knows the scene at any time and clamps outside the clip', () => {
    expect(sceneAt(0).scene).toBe('hook')
    expect(sceneAt(2).scene).toBe('glowup')
    expect(sceneAt(6).local).toBeCloseTo(0.5)
    expect(sceneAt(8).scene).toBe('verdict')
    expect(sceneAt(99).scene).toBe('outro')
    expect(sceneAt(-1).scene).toBe('hook')
  })

  it('counts the hook number up and lands it at one second', () => {
    expect(hookCount(412, 0)).toBe(0)
    expect(hookCount(412, 0.5)).toBeGreaterThan(300)
    expect(hookCount(412, 1)).toBe(412)
    expect(hookCount(412, 1.4)).toBe(412)
  })

  it('puts every sound inside the clip on a 1/8-beat grid, with no kick until the glow-up drops', () => {
    const r = weeklyRecap([rec(0, 40)], NOW, 30)
    const cues = recapCues(r)
    for (const c of cues) {
      expect(c.t).toBeGreaterThanOrEqual(0)
      expect(c.t + (c.dur ?? 0)).toBeLessThanOrEqual(RECAP_SECONDS + 1e-9)
      expect(Math.abs(c.t / (RECAP_BEAT / 4) - Math.round(c.t / (RECAP_BEAT / 4)))).toBeLessThan(1e-9)
    }
    expect(Math.min(...cues.filter((c) => c.sound === 'kick').map((c) => c.t))).toBe(1.5)
    expect(cues.filter((c) => c.sound === 'bass')).toHaveLength(5)
    expect(cues.filter((c) => c.sound === 'impact').map((c) => c.t)).toEqual([1, 3, 5.5, 6, 6.5, 8])
  })

  it('sparkles once per new body part, at most three', () => {
    expect(recapCues({ newParts: [], days: [] }).filter((c) => c.sound === 'sparkle')).toHaveLength(1)
    expect(recapCues({ newParts: ['a', 'b', 'c', 'd'], days: [] }).filter((c) => c.sound === 'sparkle')).toHaveLength(4)
  })
})

describe('weekly recap: what it says', () => {
  it('counts only camera-counted reps from the last 7 days, never corrections', () => {
    const r = weeklyRecap([rec(-9, 500), rec(-6, 20, { corrections: 3 }), rec(0, 30)], NOW, 30)
    expect(r.reps).toBe(50)
    expect(r.days).toHaveLength(7)
    expect(r.days.at(-1)).toMatchObject({ isToday: true, reps: 30, met: true, label: 'F' })
    expect(r.days[0]).toMatchObject({ reps: 20, label: 'S' })
    expect(r.bestDay?.reps).toBe(30)
    expect(r.week).toBe(isoWeek(NOW))
    expect(r.range).toBe('Dec 12 – Dec 18')
  })

  it('shows the fighter before and after the week, with the parts that appeared', () => {
    const r = weeklyRecap([rec(-20, 10), rec(-1, 60), rec(0, 60)], NOW, 30)
    expect(r.after.muscles.arms.effectiveReps).toBeGreaterThan(r.before.muscles.arms.effectiveReps)
    expect(r.newParts).toContain('Forearms')
  })

  it('calls a first week an origin story', () => {
    const r = weeklyRecap([rec(-1, 10), rec(0, 10)], NOW, 30)
    expect(r.arc).toBe('origin')
    expect(r.verdict.tag).toBe('DAY ONE')
  })

  it('calls a week with every quota met perfect', () => {
    const h = [rec(-30, 5), ...Array.from({ length: 7 }, (_, i) => rec(-i, 30, { focus: 0 }))]
    const r = weeklyRecap(h, NOW, 30)
    expect(r.quotaDays).toBe(7)
    expect(r.arc).toBe('perfect')
    expect(r.verdict.tag).toBe('PERFECT WEEK')
  })

  it('celebrates a level up during the week', () => {
    const r = weeklyRecap([rec(-30, 0, { focus: 0 }), rec(-1, 10), rec(0, 10)], NOW, 10)
    expect(r.levelAfter).toBeGreaterThan(r.levelBefore)
    expect(r.arc).toBe('level_up')
  })

  it('tells a comeback after missed weeks, and stays kind about a soft one', () => {
    const base = [rec(-60, 900), rec(-40, 30)]
    expect(weeklyRecap([...base, rec(-1, 40), rec(0, 40)], NOW, 30).arc).toBe('comeback')
    const soft = weeklyRecap([rec(-8, 300), rec(-7, 300), rec(-5, 5)], NOW, 30)
    expect(soft.arc).toBe('soft')
    expect(soft.verdict.line).toBe('Next week is the revenge arc.')
  })

  it('still makes a clip from an empty week, with a grin', () => {
    const r = weeklyRecap([rec(-30, 20)], NOW, 30)
    expect(r.arc).toBe('empty')
    expect(r.hook).toContain('begging')
    expect(r.bestDay).toBeNull()
  })

  it('always has three stat slams and prefers logged wins and losses', () => {
    const r = weeklyRecap([rec(-30, 1), rec(0, 30, { matches: [{ at: NOW, result: 'win' }, { at: NOW, result: 'loss' }, { at: NOW, result: 'win' }] })], NOW, 30)
    expect(r.stats).toHaveLength(3)
    expect(r.stats[1]).toEqual({ value: '2-1', label: 'Wins-losses' })
    expect(weeklyRecap([], NOW, 30).stats).toHaveLength(3)
  })

  it('writes a caption with the honest number', () => {
    const r = weeklyRecap([rec(-1, 30), rec(0, 30)], NOW, 30)
    expect(r.caption).toMatch(/^Week \d+: 60 camera-counted reps, 2-day streak\./)
  })

  it('verdict tags are letters only (the Street font has no good numerals)', () => {
    const arcs = [
      weeklyRecap([], NOW, 30),
      weeklyRecap([rec(0, 10)], NOW, 30),
      weeklyRecap([rec(-30, 0, { focus: 0 }), rec(-1, 10), rec(0, 10)], NOW, 10)
    ]
    for (const r of arcs) expect(r.verdict.tag).toMatch(/^[A-Z ]+$/)
  })
})
