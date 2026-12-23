import { SIDE_JOINTS } from '@readyup/pose-types'
import { angleDeg, inclinationDeg, offsetBelowLine } from './geometry'
import { sidePoints } from './points'
import type { ExerciseDefinition, GateResult, Thresholds } from './types'

export const PUSH_UP_THRESHOLDS: Thresholds = {
  top: 150,
  /**
   * cv's floor-level phone camera (2026-12-21 recording) reads locked-out arms at 136–146°, so the top
   * follows a still plank down to here, never lower. See RepCounter.effectiveTop.
   */
  topFloor: 135,
  bottom: 100,
  minVisibility: 0.6,
  bodyLineMin: 150,
  inclineMaxDeg: 35,
  /** Straight legs. From a low camera at the head end, straight legs read 140–160°. */
  kneeStraightMin: 140,
  /** A full push-up takes at least this long, top to top. Faster is a bounce, a glitch or a double count. */
  minRepMs: 400,
  maxRepMs: 10_000,
  toleranceMs: 300,
  noiseDipDeg: 20,
  hysteresisDeg: 10
}

/** Below this knee angle, with the knee down at or below the hips, the movement is a knee push-up. */
const KNEE_PUSH_UP_MAX_DEG = 120

export const pushUp: ExerciseDefinition = {
  id: 'push_up',
  name: 'Push-ups',
  beta: false,
  view: 'side',
  turnedRatio: 0.48,
  defaultThresholds: PUSH_UP_THRESHOLDS,
  cues: { deeper: 'Lower.', lockout: 'Lock out.' },
  copy: {
    unit: 'push-ups',
    primaryLabel: 'Elbow',
    notDeepEnough: (min, bottom) => `Go a little lower. Your elbows reached ${Math.round(min)}°; aim for ${Math.round(bottom)}° or less.`,
    noLockout: 'Push all the way up to finish the rep.',
    notInPosition: 'Get into a push-up position to start: hands under shoulders, body facing the floor.',
    phase: {
      waiting: 'Get into a push-up position with your arms straight to start.',
      top: 'Ready. Lower yourself until your elbows reach about 100°.',
      descending: 'Keep going down…',
      bottom: 'Good depth. Now push all the way up.',
      ascending: 'Push all the way up to finish the rep.'
    }
  },

  requiredJoints(side) {
    const j = SIDE_JOINTS[side]
    return [j.shoulder, j.elbow, j.wrist, j.hip, j.knee, j.ankle]
  },

  primaryJoints(side) {
    const j = SIDE_JOINTS[side]
    return [j.shoulder, j.elbow, j.wrist]
  },

  primary(frame, side) {
    const p = sidePoints(frame, side)
    return angleDeg(p.shoulder, p.elbow, p.wrist)
  },

  extraSignals(frame, side) {
    const p = sidePoints(frame, side)
    return {
      bodyIncline: inclinationDeg(p.shoulder, p.ankle),
      bodyLine: angleDeg(p.shoulder, p.hip, p.ankle),
      knee: angleDeg(p.hip, p.knee, p.ankle)
    }
  },

  gates(frame, side, th): GateResult[] {
    const p = sidePoints(frame, side)
    // Whole-body inclination (shoulder→ankle) is unaffected by sagging or piked hips.
    const body = inclinationDeg(p.shoulder, p.ankle)
    const horizontal = body <= th.inclineMaxDeg
    const wristDrop = p.wrist.y - p.shoulder.y
    const knee = angleDeg(p.hip, p.knee, p.ankle)
    const bodyLine = angleDeg(p.shoulder, p.hip, p.ankle)
    const hipOffset = offsetBelowLine(p.shoulder, p.ankle, p.hip)
    const kneeDown = horizontal && knee < KNEE_PUSH_UP_MAX_DEG && p.knee.y >= p.hip.y
    return [
      { id: 'body_horizontal', label: 'Body near horizontal', pass: horizontal, value: body, threshold: th.inclineMaxDeg, unit: '°', reason: 'not_in_position' },
      { id: 'hands_below_shoulders', label: 'Hands below shoulders', pass: wristDrop > 0, value: wristDrop, threshold: 0, unit: '', reason: 'not_in_position' },
      {
        // Only call it a knee push-up when the knee is clearly bent and down; a slightly soft knee or a
        // wobbly far leg is just "straighten your legs".
        id: 'legs_straight', label: 'Legs straight', pass: knee >= th.kneeStraightMin, value: knee, threshold: th.kneeStraightMin, unit: '°',
        reason: kneeDown ? 'other_exercise' : 'not_in_position', ...(kneeDown ? { suggest: 'knee_push_up' } : {})
      },
      {
        id: 'body_line', label: 'Body in a straight line', pass: bodyLine >= th.bodyLineMin, value: bodyLine, threshold: th.bodyLineMin, unit: '°',
        reason: !horizontal ? 'not_in_position' : hipOffset > 0 ? 'hips_sagging' : 'hips_piking'
      }
    ]
  }
}
