import { describe, expect, it } from 'vitest'
import { angle3Deg, angleFromShare, bodyPoints, inclination3Deg, LiftTracker, squat, type LiftDefinition } from '@readyup/exercise'
import type { PoseFrame } from '@readyup/pose-types'

const DEF: LiftDefinition = { height: (f) => f.height, curve: [[0.4, 60], [0.7, 110], [1, 170]], weight: 0.5, straightDeg: 140, relearnDeg: 160 }

/** A frame whose measured height is `h`. */
const at = (t: number, h: number): PoseFrame => ({ t, width: 1, height: h, landmarks: null })

/** Runs a steady stretch and returns the last angle. */
function hold(lift: LiftTracker, from: number, ms: number, h: number, joint: number, deep = joint, teach = true): number {
  let out = NaN
  for (let t = from; t < from + ms; t += 33) out = lift.update(at(t, h), 'left', joint, deep, teach)
  return out
}

describe('angleFromShare', () => {
  it('reads the curve, with straight lines between points and flat ends', () => {
    expect(angleFromShare(DEF.curve, 0.1)).toBe(60)
    expect(angleFromShare(DEF.curve, 0.55)).toBeCloseTo(85)
    expect(angleFromShare(DEF.curve, 1.2)).toBe(170)
  })
})

describe('LiftTracker', () => {
  it('uses the joint alone until it has seen a top', () => {
    expect(hold(new LiftTracker(DEF), 0, 500, 100, 90, 110)).toBe(100)
  })

  it('sees the drop when the picture says the joint is still straight', () => {
    const lift = new LiftTracker(DEF)
    hold(lift, 0, 500, 100, 165)
    // Facing the camera the elbow looks 150 at the bottom, but the shoulders came down to 40%.
    expect(hold(lift, 500, 300, 40, 150)).toBeLessThan(110)
  })

  it('half reps never teach it a lower top', () => {
    const lift = new LiftTracker(DEF)
    hold(lift, 0, 500, 100, 165)
    const first = hold(lift, 500, 300, 70, 120)
    for (let i = 0; i < 20; i++) hold(lift, 1000 + i * 500, 400, 70, 120)
    expect(hold(lift, 12_000, 300, 70, 120)).toBeCloseTo(first)
  })

  it('learns a new full height when the arms are certainly straight, after you or the camera moved', () => {
    const lift = new LiftTracker(DEF)
    hold(lift, 0, 500, 100, 165)
    expect(hold(lift, 500, 100, 60, 165)).toBeLessThan(150)
    expect(hold(lift, 600, 4000, 60, 165)).toBeGreaterThan(160)
  })

  it('one bad frame and frames out of position teach nothing', () => {
    const lift = new LiftTracker(DEF)
    const top = hold(lift, 0, 500, 100, 165)
    lift.update(at(500, 400), 'left', 165, 165, true)
    expect(hold(lift, 533, 100, 100, 165)).toBeCloseTo(top)
    hold(lift, 700, 500, 300, 165, 165, false)
    expect(hold(lift, 1300, 200, 100, 165)).toBeCloseTo(top)
  })
})

describe('3D geometry', () => {
  it('measures a joint and a tilt that point at the camera', () => {
    expect(angle3Deg({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })).toBeCloseTo(90)
    expect(inclination3Deg({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 })).toBeCloseTo(0)
    expect(inclination3Deg({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })).toBeCloseTo(90)
    expect(inclination3Deg({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })).toBe(0)
  })

  it('falls back to the flat picture without a 3D pose', () => {
    const landmarks = Array.from({ length: 33 }, (_, i) => ({ x: i / 100, y: 0.5, z: 9, visibility: 1 }))
    const f: PoseFrame = { t: 0, width: 100, height: 200, landmarks }
    expect(bodyPoints(f, 'left').shoulder).toEqual({ x: 11, y: 100, z: 0 })
    expect(bodyPoints({ ...f, world: landmarks }, 'left').shoulder).toEqual({ x: 0.11, y: 0.5, z: 9 })
  })
})

describe('squat height', () => {
  it('a lifted knee is not a squat: height is measured to the foot you stand on', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
    for (const i of [23, 24]) landmarks[i]!.y = 0.5
    for (const i of [27, 28]) landmarks[i]!.y = 0.9
    const f: PoseFrame = { t: 0, width: 100, height: 100, landmarks }
    const lift = squat.lift!
    const standing = lift.height(f, 'left')
    landmarks[27]!.y = 0.65
    expect(lift.height(f, 'left')).toBeCloseTo(standing)
    expect(lift.height(f, 'right')).toBeCloseTo(standing)
    landmarks[28]!.visibility = 0.1
    expect(lift.height(f, 'left')).toBeCloseTo(15)
  })
})
