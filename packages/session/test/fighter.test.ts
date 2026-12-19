import { describe, expect, it } from 'vitest'
import { FADE_FLOOR, FADE_MAX, FADE_START, MUSCLE_MEMORY, PART_MIN, decayOf, fadeRate, fighterAt, peakOf, fighterParts, fighterState, gearFor, newParts, nextGear, nextPart, partSize, growthFromReps, levelFromGrowth, type SessionRecord } from '@readyup/session'

const DAY = 86_400_000
// Noon local time, so day boundaries are unambiguous.
const D0 = new Date(2026, 11, 1, 12).getTime()

function rec(dayOffset: number, exerciseId: string, cameraCounted: number, extra: Partial<SessionRecord['move']> = {}): SessionRecord {
  const at = D0 + dayOffset * DAY
  return {
    id: `r${dayOffset}${exerciseId}${cameraCounted}`, startedAt: at - 30 * 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId, reps: 10, gameId: null }, task: '',
    focus: { measuredMs: 25 * 60_000, targetMs: 25 * 60_000, pauseCount: 0, endedEarly: false }, taskResult: 'done',
    move: { exerciseId, target: 10, cameraCounted, corrections: [], override: null, completedAt: at, ...extra },
    launches: [], matches: []
  }
}

describe('growth curve', () => {
  it('starts at zero, gains fast early and slowly later, and caps at full size', () => {
    expect(growthFromReps(0)).toBe(0)
    const g100 = growthFromReps(100), g1000 = growthFromReps(1000), g8000 = growthFromReps(8000)
    expect(g100).toBeGreaterThan(0)
    expect(g1000 - g100).toBeLessThan((g100 - 0) * 9) // diminishing returns
    expect(g8000).toBeCloseTo(1)
    expect(growthFromReps(50_000)).toBe(1)
  })
  it('levels run 1 to 21', () => {
    expect(levelFromGrowth(0)).toBe(1)
    expect(levelFromGrowth(0.5)).toBe(11)
    expect(levelFromGrowth(1)).toBe(21)
  })
})

describe('your fighter', () => {
  it('a brand-new fighter is level 1 everywhere', () => {
    const f = fighterState([], D0)
    expect(f.level).toBe(1)
    expect(f.missedDays).toBe(0)
    expect(f.faded).toBe(false)
  })

  it('each exercise feeds its own muscles', () => {
    const f = fighterState([rec(0, 'squat', 30), rec(0, 'push_up', 20), rec(0, 'knee_push_up', 5), rec(0, 'sit_up', 12)], D0)
    expect(f.muscles.legs.lifetimeReps).toBe(30)
    expect(f.muscles.arms.lifetimeReps).toBe(25)
    expect(f.muscles.chest.lifetimeReps).toBe(25)
    expect(f.muscles.core.lifetimeReps).toBe(12)
  })

  it('only camera-counted reps grow muscle: corrections and overrides add nothing', () => {
    const f = fighterState([
      rec(0, 'squat', 4, { corrections: [{ t: D0, delta: 1, cameraCountAtTime: 4 }] }),
      rec(0, 'push_up', 0, { override: { at: D0, reason: 'injury', choice: 'self_report', selfReported: 10 } })
    ], D0)
    expect(f.muscles.legs.lifetimeReps).toBe(4)
    expect(f.muscles.arms.lifetimeReps).toBe(0)
  })

  it('decay ramps: one slip is a scratch, a week costs about a quarter, a month hits the floor', () => {
    const history = [rec(0, 'squat', 1000)]
    const one = fighterState(history, D0 + 2 * DAY)
    expect(one.muscles.legs.effectiveReps).toBeCloseTo(1000 * (1 - FADE_START))
    const week = fighterState(history, D0 + 8 * DAY)
    expect(week.missedDays).toBe(7)
    expect(week.missedRun).toBe(7)
    expect(week.faded).toBe(true)
    expect(week.muscles.legs.effectiveReps / 1000).toBeGreaterThan(0.7)
    expect(week.muscles.legs.effectiveReps / 1000).toBeLessThan(0.8)
    const month = fighterState(history, D0 + 31 * DAY)
    expect(month.muscles.legs.effectiveReps).toBeCloseTo(1000 * FADE_FLOOR)
    expect(month.muscles.legs.lifetimeReps).toBe(1000)
  })

  it('each missed day in a row costs a point more, up to the cap; a good day resets the ramp', () => {
    expect(fadeRate(0)).toBe(0)
    expect(fadeRate(1)).toBe(FADE_START)
    expect(fadeRate(2)).toBeCloseTo(FADE_START + 0.01)
    expect(fadeRate(30)).toBe(FADE_MAX)
    // Miss 3 days, train, miss 1: the last miss is a first miss again.
    const f = fighterState([rec(0, 'squat', 1000), rec(4, 'squat', 1)], D0 + 6 * DAY)
    expect(f.missedRun).toBe(1)
    expect(f.nextFade).toBeCloseTo(fadeRate(2))
  })

  it('remembers the size before the current run of missed days, for the shrink moment', () => {
    const f = fighterState([rec(0, 'squat', 1000)], D0 + 4 * DAY)
    expect(f.beforeRun.legs).toBe(1000)
    expect(f.muscles.legs.effectiveReps).toBeLessThan(1000)
    const fresh = fighterState([rec(0, 'squat', 1000)], D0 + DAY)
    expect(fresh.missedRun).toBe(0)
    expect(fresh.beforeRun.legs).toBe(fresh.muscles.legs.effectiveReps)
  })

  it('muscle memory: below your best, reps rebuild double until you are back, then count once', () => {
    const faded = fighterState([rec(0, 'squat', 1000)], D0 + 8 * DAY)
    const gap = 1000 - faded.muscles.legs.effectiveReps
    const half = Math.floor(gap / MUSCLE_MEMORY / 2)
    const partWay = fighterState([rec(0, 'squat', 1000), rec(8, 'squat', half)], D0 + 8 * DAY)
    expect(partWay.muscles.legs.effectiveReps).toBeCloseTo(faded.muscles.legs.effectiveReps + half * MUSCLE_MEMORY)
    expect(partWay.muscles.legs.lifetimeReps).toBe(1000 + half) // honest totals: each rep once
    const back = fighterState([rec(0, 'squat', 1000), rec(8, 'squat', Math.ceil(gap / 2) + 100)], D0 + 8 * DAY)
    expect(back.faded).toBe(false)
    expect(back.muscles.legs.effectiveReps).toBeCloseTo(1000 + 100 + (Math.ceil(gap / 2) - gap / 2))
  })

  it('names what decay took, including parts that disappeared, and how many reps rebuild double', () => {
    const f = fighterState([rec(0, 'sit_up', 320)], D0 + 12 * DAY)
    const d = decayOf(f)
    expect(d.lost).toBeGreaterThan(0.2)
    expect(d.lostParts).toContain('Six-pack')
    expect(d.lostThisRunParts).toContain('Six-pack')
    expect(d.memoryReps.core).toBe(Math.ceil((320 - f.muscles.core.effectiveReps) / 2))
    expect(d.memoryReps.legs).toBe(0)
    const best = peakOf(f)
    expect(best.muscles.core.effectiveReps).toBe(320)
    expect(best.faded).toBe(false)
    expect(fighterAt(f, f.beforeRun).muscles.core.effectiveReps).toBe(320)
  })

  it('never fades below a quarter of its best', () => {
    const f = fighterState([rec(0, 'squat', 1000)], D0 + 400 * DAY)
    expect(f.muscles.legs.effectiveReps).toBeCloseTo(1000 * FADE_FLOOR)
  })

  it('today is not a missed day until it is over', () => {
    expect(fighterState([rec(0, 'squat', 10)], D0 + 3 * 3_600_000).missedDays).toBe(0)
    expect(fighterState([rec(0, 'squat', 10)], D0 + DAY).missedDays).toBe(0)
    expect(fighterState([rec(0, 'squat', 10)], D0 + 2 * DAY).missedDays).toBe(1)
  })

  it('training again wins it back', () => {
    const f = fighterState([rec(0, 'squat', 1000), rec(10, 'squat', 300)], D0 + 10 * DAY)
    expect(f.muscles.legs.effectiveReps).toBeGreaterThan(1000)
    expect(f.faded).toBe(false)
  })

  it('order of records does not matter', () => {
    const a = [rec(0, 'squat', 50), rec(2, 'push_up', 40), rec(5, 'sit_up', 30)]
    expect(fighterState([...a].reverse(), D0 + 9 * DAY)).toEqual(fighterState(a, D0 + 9 * DAY))
  })
})

describe('fighter gear', () => {
  it('unlocks gear by level and names the next one to chase', () => {
    expect(gearFor(1)).toEqual([])
    expect(gearFor(6)).toEqual(['headband', 'wraps'])
    expect(gearFor(25)).toEqual(['headband', 'wraps', 'aura', 'sparks', 'halo'])
    expect(nextGear(1)).toEqual({ name: 'Headband', level: 3 })
    expect(nextGear(12)).toEqual({ name: 'Lightning fists', level: 15 })
    expect(nextGear(25)).toBeNull()
  })
})

describe('body parts', () => {
  it('level 1 is a bare stick figure', () => {
    const f = fighterState([], D0)
    expect(Object.values(fighterParts(f)).every((s) => s === 0)).toBe(true)
  })
  it('first reps unlock the first part of that group only, visibly', () => {
    const f = fighterState([rec(0, 'push_up', 10)], D0)
    const p = fighterParts(f)
    expect(p.biceps).toBeGreaterThan(PART_MIN)
    expect(p.pecs).toBeGreaterThan(PART_MIN)
    expect(p.forearms).toBe(0)
    expect(p.quads).toBe(0)
  })
  it('parts grow with reps and cap at full size', () => {
    expect(partSize(0, 1, 100)).toBe(0)
    expect(partSize(1, 1, 100)).toBe(PART_MIN)
    expect(partSize(50, 1, 100)).toBeGreaterThan(partSize(10, 1, 100))
    expect(partSize(5000, 1, 100)).toBe(1)
  })
  it('names new parts and the next one to chase', () => {
    const before = fighterState([rec(0, 'push_up', 30)], D0)
    const after = fighterState([rec(0, 'push_up', 30), rec(0, 'push_up', 15)], D0)
    expect(newParts(before, after)).toEqual(['Forearms'])
    const next = nextPart(before, ['arms', 'chest'])
    expect(next).toEqual({ name: 'Forearms', group: 'arms', reps: 10 })
    expect(nextPart(fighterState([], D0))?.reps).toBe(1)
  })
  it('camera-counted reps only: corrections build nothing', () => {
    const f = fighterState([rec(0, 'squat', 0, { corrections: [{ t: 1, delta: 1, cameraCountAtTime: 0 }] })], D0)
    expect(fighterParts(f).quads).toBe(0)
  })
})
