import { SIDE_JOINTS } from '@readyup/pose-types'
import { angle3Deg, angleDeg, inclination3Deg, inclinationDeg } from './geometry'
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
  /** Here: maximum knee angle, so the knees stay bent. */
  kneeStraightMin: 145,
  /** A full sit-up takes at least this long, lying back to lying back. */
  minRepMs: 600,
  maxRepMs: 10_000,
  toleranceMs: 300,
  noiseDipDeg: 10,
  hysteresisDeg: 10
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
    return [j.shoulder, j.hip, j.knee, j.ankle]
  },

  primaryJoints(side) {
    const j = SIDE_JOINTS[side]
    return [j.shoulder, j.hip, j.knee]
  },

  primary(frame, side) {
    // The back's own tilt, not the hip angle: with the heels close, lying flat reads the same hip angle as half way up.
    const p = bodyPoints(frame, side)
    return 180 - inclination3Deg(p.hip, p.shoulder)
  },

  extraSignals(frame, side) {
    const p = sidePoints(frame, side)
    return { torsoIncline: inclinationDeg(p.hip, p.shoulder), knee: angleDeg(p.hip, p.knee, p.ankle) }
  },

  gates(frame, side, th): GateResult[] {
    const p = sidePoints(frame, side)
    const b = bodyPoints(frame, side)
    const knee = angle3Deg(b.hip, b.knee, b.ankle)
    return [
      { id: 'knees_bent', label: 'Knees bent', pass: knee <= th.kneeStraightMin, value: knee, threshold: th.kneeStraightMin, unit: '°', reason: 'not_in_position' },
      { id: 'on_the_floor', label: 'Hips on the floor', pass: p.hip.y >= p.knee.y, value: p.hip.y - p.knee.y, threshold: 0, unit: '', reason: 'not_in_position' }
    ]
  }
}
