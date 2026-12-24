import { SIDE_JOINTS, type PoseFrame, type Side } from '@readyup/pose-types'
import { angle3Deg, angleDeg, elevation3Deg, inclinationDeg } from './geometry'
import { bodyPoints, sidePoints } from './points'
import type { ExerciseDefinition, GateResult, Thresholds } from './types'

export const SIT_UP_THRESHOLDS: Thresholds = {
  /** How far the back is from upright, 90 (sitting straight) to 180 (flat on the floor). Lying back. */
  top: 158,
  /** Sat up: the back at least 52° off the floor. Real sit-ups reach 50–90°, a crunch about 35°. */
  bottom: 128,
  minVisibility: 0.6,
  bodyLineMin: 0,
  inclineMaxDeg: 0,
  /** Here: maximum knee angle once the back is off the floor, so the knees are bent when you sit up. */
  kneeStraightMin: 145,
  /**
   * From the back leaving the floor to it being down again. Lying flat isn't part of it: real sit-ups done at 1.2 s each
   * measure 0.5 to 0.75 s here.
   */
  minRepMs: 500,
  maxRepMs: 10_000,
  toleranceMs: 300,
  noiseDipDeg: 10,
  hysteresisDeg: 10
}

/** The knees may slide straight while the back is still this close to flat. Any higher, they must be bent. */
const KNEES_FREE_DEG = 140

/** Lying flat: the back level with the floor. */
const FLAT_DEG = 180

/** Seen from the feet, a camera that looks down shows the knees up to this far below the hips. */
const KNEES_BELOW_DEG = 35

/** 0 with the back side-on to the camera, 1 when it points straight at it or away. */
function backTurned(frame: PoseFrame, side: Side): number {
  const { hip, shoulder } = bodyPoints(frame, side)
  const flat = Math.hypot(shoulder.x - hip.x, shoulder.z - hip.z)
  return flat === 0 ? 0 : Math.abs(shoulder.z - hip.z) / flat
}

/**
 * Full sit-ups: from lying back to sitting up (torso about 70° or more from the floor) and back.
 * Beta until real-camera testing supports it, because pose models track lying-down bodies less
 * reliably. Crunches are a different movement and are not counted here.
 */
export const sitUp: ExerciseDefinition = {
  id: 'sit_up',
  name: 'Sit-ups',
  beta: true,
  view: 'side',
  turnedRatio: null,
  defaultThresholds: SIT_UP_THRESHOLDS,
  cues: { deeper: 'All the way up.', lockout: 'Lie all the way back.' },
  copy: {
    unit: 'sit-ups',
    primaryLabel: 'Back',
    notDeepEnough: () => 'Sit all the way up. A crunch doesn\'t count as a full sit-up.',
    noLockout: 'Lie all the way back to finish the rep.',
    notInPosition: 'Lie on your back with your knees bent and your side to the camera.',
    phase: {
      waiting: 'Lie back with your knees bent and your side to the camera to start.',
      top: 'Ready. Sit all the way up.',
      descending: 'Keep coming up…',
      bottom: 'Good. Now lie all the way back.',
      ascending: 'Lie all the way back to finish the rep.'
    }
  },

  requiredJoints(side) {
    const j = SIDE_JOINTS[side]
    // Not the ankles: from an angle they hide behind the knees, and where the model puts them is good enough for the gate.
    return [j.shoulder, j.hip, j.knee]
  },

  primaryJoints(side) {
    const j = SIDE_JOINTS[side]
    return [j.shoulder, j.hip, j.knee]
  },

  primary(frame, side) {
    // The back's own tilt, not the hip angle: with the heels close, lying flat reads the same hip angle as half way up.
    const p = bodyPoints(frame, side)
    return FLAT_DEG - elevation3Deg(p.hip, p.shoulder)
  },

  floor: { flatDeg: FLAT_DEG, turned: backTurned },

  extraSignals(frame, side) {
    const p = sidePoints(frame, side)
    return { torsoIncline: inclinationDeg(p.hip, p.shoulder), knee: angleDeg(p.hip, p.knee, p.ankle) }
  },

  gates(frame, side, th): GateResult[] {
    const p = sidePoints(frame, side)
    const b = bodyPoints(frame, side)
    const knee = angle3Deg(b.hip, b.knee, b.ankle)
    const lyingBack = FLAT_DEG - elevation3Deg(b.hip, b.shoulder) >= KNEES_FREE_DEG
    const onFloor = p.hip.y >= p.knee.y || elevation3Deg(b.hip, b.knee) >= -KNEES_BELOW_DEG * backTurned(frame, side) ** 2
    return [
      { id: 'knees_bent', label: 'Knees bent', pass: lyingBack || knee <= th.kneeStraightMin, value: knee, threshold: th.kneeStraightMin, unit: '°', reason: 'not_in_position' },
      { id: 'on_the_floor', label: 'Hips on the floor', pass: onFloor, value: p.hip.y - p.knee.y, threshold: 0, unit: '', reason: 'not_in_position' }
    ]
  }
}
