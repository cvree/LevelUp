import { describe, expect, it } from 'vitest'
import { RepCounter, exerciseById, setupChecks } from '@readyup/exercise'
import { generate, presetById } from '@readyup/sim'
import { FloorTracker } from '../src/floor'
import { LM, type Landmark, type PoseFrame } from '@readyup/pose-types'

type Edit = (world: Landmark[], image: Landmark[]) => void

function count(preset: string, edit: Edit, turnDeg = 0): number {
  const p = presetById(preset)!
  const c = new RepCounter(exerciseById('sit_up'))
  let n = 0
  for (const f of generate(p.segments, { ...p.options, turnDeg })) {
    const world = f.world?.map((l) => ({ ...l })) ?? null
    const landmarks = f.landmarks?.map((l) => ({ ...l })) ?? null
    if (world && landmarks) edit(world, landmarks)
    const frame: PoseFrame = { ...f, world, landmarks }
    n = c.update(frame).count
  }
  return n
}

/** Tips the camera so the shoulders of someone lying flat read `deg` below their hips. */
const tilt = (deg: number): Edit => (world) => {
  const a = (deg * Math.PI) / 180
  for (const l of world) {
    const { x, y } = l
    l.x = x * Math.cos(a) + y * Math.sin(a)
    l.y = y * Math.cos(a) - x * Math.sin(a)
  }
}

/** Legs in line with the floor, whatever the back does: a face-down back bend, not a sit-up. */
const straightLegs: Edit = (world) => {
  for (const [hip, knee, ankle] of [[LM.LEFT_HIP, LM.LEFT_KNEE, LM.LEFT_ANKLE], [LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE]] as const) {
    const h = world[hip]!
    world[knee] = { ...world[knee]!, x: h.x + 0.45, y: h.y, z: h.z }
    world[ankle] = { ...world[ankle]!, x: h.x + 0.85, y: h.y, z: h.z }
  }
}

/** A camera up on a desk, looking down `deg`: whatever is farther away reads higher. */
const lookDown = (deg: number): Edit => (world) => {
  const a = (deg * Math.PI) / 180
  for (const l of world) {
    const { y, z } = l
    l.y = y * Math.cos(a) - z * Math.sin(a)
    l.z = z * Math.cos(a) + y * Math.sin(a)
  }
}

describe('sit-ups seen by a raised camera', () => {
  it.each([[50, 20], [70, 20], [85, 30]])('counts every rep turned %i° with the camera looking %i° down', (turn, down) => {
    expect(count('situp_full', lookDown(down), turn)).toBe(10)
  })
  it.each([[0, 30], [50, 20], [70, 20], [70, 30], [85, 30]])('never counts crunches turned %i° with the camera looking %i° down', (turn, down) => {
    expect(count('situp_crunch', lookDown(down), turn)).toBe(0)
  })
  it('does not take a back held off the floor for a tilted camera, side-on', () => {
    const c = new RepCounter(exerciseById('sit_up'))
    let n = 0
    const leanBack = [{ kind: 'hold', pose: 'situp', deg: 40, durationMs: 3000 }, { kind: 'reps', pose: 'situp', reps: 5, topDeg: 40, bottomDeg: 85, descendMs: 800, ascendMs: 800, holdTopMs: 300, holdBottomMs: 200 }] as const
    for (const f of generate([...leanBack], {})) n = c.update(f).count
    expect(n).toBe(0)
  })
  it('setup lets an angled view through, and asks for a side view from straight ahead', () => {
    const angle = (turnDeg: number): ReturnType<typeof setupChecks>[number] => {
      const frame = generate(presetById('situp_full')!.segments, { turnDeg, noisePx: 0 })[5]!
      return setupChecks({ frame, def: exerciseById('sit_up'), luma: 120, minVisibility: 0.6 }).find((c) => c.id === 'angle')!
    }
    expect(angle(50)).toMatchObject({ pass: true, advice: true })
    expect(angle(85).pass).toBe(false)
  })
})

describe('sit-ups with the camera or the legs not quite as asked', () => {
  it.each([0, 10, 25])('counts full sit-ups with the camera tipped %i°', (deg) => expect(count('situp_full', tilt(deg))).toBe(10))
  it.each([0, 10, 20, 30])('never counts crunches with the camera tipped %i°', (deg) => expect(count('situp_crunch', tilt(deg))).toBe(0))
  it('counts when the legs slide straight only while lying back', () => {
    const n = count('situp_full', (world, image) => {
      const back = world[LM.LEFT_HIP]!.y - world[LM.LEFT_SHOULDER]!.y
      if (back < 0.15) straightLegs(world, image)
    })
    expect(n).toBe(10)
  })
  it('never counts with straight legs while the back comes up', () => expect(count('situp_full', straightLegs)).toBe(0))
  it('counts with the ankles hidden behind the knees', () => {
    expect(count('situp_full', (_w, image) => { for (const i of [LM.LEFT_ANKLE, LM.RIGHT_ANKLE]) image[i]!.visibility = 0.3 })).toBe(10)
  })
})

describe('a camera tilt learned from a bad moment', () => {
  /** Lies at `deg` for `ms`, and returns the last corrected angle. */
  const lie = (f: FloorTracker, deg: number, from: number, ms: number, stuck: boolean): number => {
    let out = NaN
    for (let t = from; t < from + ms; t += 33) out = f.update(deg, t, 0, false, 160, 110, true, stuck)
    return out
  }
  it('fades while you wait to start, so one glitch cannot block a whole set', () => {
    const f = new FloorTracker(180)
    lie(f, 205, 0, 1000, false)
    expect(lie(f, 170, 1000, 33, false)).toBeLessThan(150)
    expect(lie(f, 170, 1033, 4000, true)).toBeGreaterThan(160)
  })
  it('is kept in the middle of a rep', () => {
    const f = new FloorTracker(180)
    lie(f, 205, 0, 1000, false)
    expect(lie(f, 170, 1000, 4000, false)).toBeLessThan(150)
  })
})
