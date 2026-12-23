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
  it.each([['push_up', 'full_normal'], ['squat', 'squat_full'], ['knee_push_up', 'knee_push_ups']])('%s: 30° off side-on still counts everything', (ex, preset) => {
    const r = run(ex, preset, 30)
    expect(r.count).toBe(10)
    expect(r.turned).toBe(false)
  })

  it.each([['push_up', 'full_normal'], ['squat', 'squat_full']])('%s: 50° off blames the camera, not the person', (ex, preset) => {
    const r = run(ex, preset, 50)
    expect(r.turned).toBe(true)
    expect(r.events).toHaveLength(10)
    expect(new Set(r.events.map((e) => e.reason))).toEqual(new Set(['camera_angle']))
    expect(r.events[0]!.message).toMatch(/Turn your side to it/)
  })

  it('side-on half reps still say go lower', () => {
    expect(new Set(run('push_up', 'half_reps', 0).events.map((e) => e.reason))).toEqual(new Set(['not_deep_enough']))
  })

  it('sit-ups read fine from an angle, so nobody is told to turn', () => {
    const r = run('sit_up', 'situp_full', 50)
    expect(r.count).toBe(10)
    expect(r.turned).toBe(false)
  })

  it('setup advises before it blocks', () => {
    const at = (turnDeg: number): ReturnType<typeof setupChecks>[number] => {
      const frame = generate(presetById('full_normal')!.segments, { turnDeg, noisePx: 0 })[5]!
      return setupChecks({ frame, def: exerciseById('push_up'), luma: 120, minVisibility: 0.6 }).find((c) => c.id === 'angle')!
    }
    expect(at(0)).toMatchObject({ pass: true, hint: 'Side-on, good' })
    expect(at(43)).toMatchObject({ pass: true, advice: true })
    expect(at(55).pass).toBe(false)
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
