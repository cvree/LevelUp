import { describe, expect, it } from 'vitest'
import { CueThrottle, EXERCISE_LIST, RepCounter, countCue, exerciseById, missCue, setupChecks, type ReasonCode, type RepEvent } from '@readyup/exercise'
import { generate, presetById } from '@readyup/sim'

function run(exercise: string, preset: string, turnDeg: number): { count: number; events: RepEvent[]; turned: boolean } {
  const c = new RepCounter(exerciseById(exercise))
  const p = presetById(preset)!
  const events: RepEvent[] = []
  let count = 0
  let turned = false
  for (const f of generate(p.segments, { ...p.options, turnDeg })) {
    const s = c.update(f)
    events.push(...s.events)
    count = s.count
    turned = s.turned
  }
  return { count, events, turned }
}

describe('camera angle', () => {
  const FULL = [['push_up', 'full_normal'], ['knee_push_up', 'knee_push_ups'], ['squat', 'squat_full'], ['sit_up', 'situp_full']] as const
  it.each(FULL.flatMap(([ex, preset]) => [0, 30, 50, 70].map((deg) => [ex, deg, preset] as const)))('%s: %i° off side-on counts every rep', (ex, deg, preset) => {
    const r = run(ex, preset, deg)
    expect(r.count).toBe(10)
    expect(r.events.filter((e) => e.outcome !== 'counted')).toEqual([])
  })

  it.each([['push_up', 'half_reps'], ['squat', 'squat_half'], ['knee_push_up', 'knee_half'], ['sit_up', 'situp_crunch']])('%s: half reps never count from any angle', (ex, preset) => {
    for (const deg of [0, 30, 50, 70]) expect(run(ex, preset, deg).count).toBe(0)
  })

  it('facing the camera, a shallow push-up blames the view as well as the depth', () => {
    const r = run('push_up', 'half_reps', 80)
    expect(r.turned).toBe(true)
    expect(new Set(r.events.map((e) => e.reason))).toEqual(new Set(['camera_angle']))
  })

  it('side-on half reps still say go lower', () => {
    expect(new Set(run('push_up', 'half_reps', 0).events.map((e) => e.reason))).toEqual(new Set(['not_deep_enough']))
  })

  it('setup never blocks an angle the counter can handle', () => {
    const at = (turnDeg: number): ReturnType<typeof setupChecks>[number] => {
      const frame = generate(presetById('full_normal')!.segments, { turnDeg, noisePx: 0 })[5]!
      return setupChecks({ frame, def: exerciseById('push_up'), luma: 120, minVisibility: 0.6 }).find((c) => c.id === 'angle')!
    }
    expect(at(0)).toMatchObject({ pass: true, hint: 'Side-on, good' })
    expect(at(43).pass).toBe(true)
    expect(at(80)).toMatchObject({ pass: true, advice: true })
  })
})

describe('spoken cues', () => {
  it('says the count, and when one is left', () => {
    expect(countCue(3, 10)).toBe('3')
    expect(countCue(9, 10)).toBe('9. One more.')
    expect(countCue(10, 10)).toBe('10')
    expect(countCue(12, 10)).toBe('12')
  })

  it('every correction is short enough to hear between two reps', () => {
    const reasons: ReasonCode[] = ['not_deep_enough', 'no_lockout', 'camera_angle', 'hips_sagging', 'hips_piking', 'too_fast', 'too_slow', 'tracking_lost', 'camera_interrupted']
    for (const def of EXERCISE_LIST) {
      for (const r of reasons) expect(missCue(r, def)!.split(' ').length).toBeLessThanOrEqual(7)
      expect(missCue('not_in_position', def)).toBeNull()
    }
    expect(missCue('not_deep_enough', exerciseById('push_up'))).toBe('Lower.')
    expect(missCue('no_lockout', exerciseById('squat'))).toBe('Stand all the way up.')
  })

  it('doesn\'t nag: the same correction waits, a different one doesn\'t', () => {
    const t = new CueThrottle()
    expect(t.allow('Lower.', 0)).toBe(true)
    expect(t.allow('Lower.', 2000)).toBe(false)
    expect(t.allow('Hips up.', 2500)).toBe(true)
    expect(t.allow('Lower.', 3000)).toBe(true)
    expect(t.allow('Lower.', 7100)).toBe(true)
  })
})
