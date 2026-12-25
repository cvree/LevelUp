import { SIDE_JOINTS } from '@readyup/pose-types'
import { angleDeg, inclination3Deg, inclinationDeg } from './geometry'
import type { LiftDefinition } from './lift'
import { bodyPoints, sidePoints } from './points'
import type { ExerciseDefinition, GateResult, Thresholds } from './types'

export const SQUAT_THRESHOLDS: Thresholds = {
  top: 150,
  bottom: 100,
  minVisibility: 0.6,
  bodyLineMin: 0,
  /** Here: minimum torso inclination from horizontal, so bending over to pick something up doesn't count. Real squats
   *  lean to about 32–40° at the bottom (measured on clips of real people), so this sits well under that. */
  inclineMaxDeg: 20,
  kneeStraightMin: 0,
  /** A full squat takes at least this long, top to top. */
  minRepMs: 500,
  maxRepMs: 10_000,
  toleranceMs: 300,
  noiseDipDeg: 15,
  hysteresisDeg: 10
}

/** The other foot counts as seen from this visibility on. */
const FOOT_SEEN_VISIBILITY = 0.5

/** Hips above the foot you stand on. The curve is measured on side-on clips of real squats. */
export const SQUAT_LIFT: LiftDefinition = {
  height(frame, side) {
    const p = sidePoints(frame, side)
    // The lower foot of the two: lifting one knee (high knees) brings that foot up, but the hips never came down.
    const other = side === 'left' ? 'right' : 'left'
    const seen = (frame.landmarks?.[SIDE_JOINTS[other].ankle]?.visibility ?? 0) >= FOOT_SEEN_VISIBILITY
    const foot = seen ? Math.max(p.ankle.y, sidePoints(frame, other).ankle.y) : p.ankle.y
    return foot - p.hip.y
  },
  curve: [[0.25, 43], [0.35, 57], [0.45, 75], [0.55, 86], [0.65, 100], [0.75, 115], [0.85, 133], [0.92, 150], [0.97, 170], [1, 175]],
  weight: 0.8,
  straightDeg: 160,
  relearnDeg: 162
}

/** Legs this straight count as standing, and then the back has to be at least this upright (degrees). */
const STANDING_KNEE_DEG = 150
const STANDING_TORSO_DEG = 40

export const squat: ExerciseDefinition = {
  id: 'squat',
  name: 'Squats',
  beta: false,
  view: 'side_or_angle',
  turnedRatio: null,
  defaultThresholds: SQUAT_THRESHOLDS,
  cues: { deeper: 'Deeper.', lockout: 'Stand all the way up.' },
  copy: {
    unit: 'squats',
    primaryLabel: 'Knee',
    notDeepEnough: (min, bottom) => `Sit a little deeper. Your knees reached ${Math.round(min)}°; aim for ${Math.round(bottom)}° or less.`,
    noLockout: 'Stand all the way up to finish the rep.',
    notInPosition: 'Stand tall, side-on or at an angle to the camera, to start.',
    phase: {
      waiting: 'Stand tall with your whole body in view to start.',
      top: 'Ready. Sit back and down until your knees reach about 100°.',
      descending: 'Keep sitting back…',
      bottom: 'Good depth. Now stand all the way up.',
      ascending: 'Stand all the way up to finish the rep.'
    }
  },

  requiredJoints(side) {
    const j = SIDE_JOINTS[side]
    return [j.shoulder, j.hip, j.knee, j.ankle]
  },

  primaryJoints(side) {
    const j = SIDE_JOINTS[side]
    return [j.hip, j.knee, j.ankle]
  },

  primary(frame, side) {
    const p = sidePoints(frame, side)
    return angleDeg(p.hip, p.knee, p.ankle)
  },

  lift: SQUAT_LIFT,
  commonPose: true,

  extraSignals(frame, side) {
    const p = sidePoints(frame, side)
    return { torsoIncline: inclinationDeg(p.hip, p.shoulder), hip: angleDeg(p.shoulder, p.hip, p.knee) }
  },

  gates(frame, side, th): GateResult[] {
    const p = sidePoints(frame, side)
    const b = bodyPoints(frame, side)
    const torso = inclination3Deg(b.hip, b.shoulder)
    // Standing tall, the back is upright too. Lying or leaning on your hands with straight legs isn't standing.
    const upright = angleDeg(p.hip, p.knee, p.ankle) >= STANDING_KNEE_DEG ? Math.max(th.inclineMaxDeg, STANDING_TORSO_DEG) : th.inclineMaxDeg
    return [
      { id: 'torso_upright', label: 'Chest up', pass: torso >= upright && p.shoulder.y < p.hip.y, value: torso, threshold: upright, unit: '°', reason: 'not_in_position' },
      { id: 'feet_down', label: 'Feet below knees', pass: p.ankle.y > p.knee.y, value: p.ankle.y - p.knee.y, threshold: 0, unit: '', reason: 'not_in_position' }
    ]
  }
}
