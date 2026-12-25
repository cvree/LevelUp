import { SIDE_JOINTS } from '@readyup/pose-types'
import { angle3Deg, angleDeg, inclination3Deg, inclinationDeg, offsetBelowLine } from './geometry'
import type { LiftDefinition } from './lift'
import { bodyPoints, sidePoints } from './points'
import type { ExerciseDefinition, GateResult, Thresholds } from './types'

export const PUSH_UP_THRESHOLDS: Thresholds = {
  /** Arms straight enough. Read from the elbow and from how high the shoulders are, see PUSH_UP_LIFT. */
  top: 142,
  bottom: 100,
  minVisibility: 0.6,
  bodyLineMin: 145,
  inclineMaxDeg: 35,
  /** Straight legs, in 3D. Real push-ups sit at 154° or more, knee push-ups around 138°. */
  kneeStraightMin: 146,
  /** A full push-up takes at least this long, top to top. Faster is a bounce, a glitch or a double count. */
  minRepMs: 400,
  maxRepMs: 10_000,
  toleranceMs: 300,
  noiseDipDeg: 14,
  hysteresisDeg: 10
}

/** Above this the hand is really seen, not guessed behind the body. */
const HAND_SEEN_VISIBILITY = 0.8

/** Shoulders above hands, by the lower hand when both are seen: lifting one hand off the floor isn't going down. The curve is measured on side-on clips of real push-ups. */
export const PUSH_UP_LIFT: LiftDefinition = {
  height(frame, side) {
    const near = sidePoints(frame, side)
    const far = sidePoints(frame, side === 'left' ? 'right' : 'left')
    const j = SIDE_JOINTS[side === 'left' ? 'right' : 'left']
    const farSeen = Math.min(frame.landmarks?.[j.wrist]?.visibility ?? 0, frame.landmarks?.[j.shoulder]?.visibility ?? 0) >= HAND_SEEN_VISIBILITY
    const h = near.wrist.y - near.shoulder.y
    return farSeen ? Math.max(h, far.wrist.y - far.shoulder.y) : h
  },
  curve: [[0.2, 60], [0.35, 71], [0.45, 76], [0.55, 90], [0.65, 106], [0.75, 121], [0.85, 140], [0.95, 163], [1, 172]],
  weight: 0.7,
  straightDeg: 140,
  relearnDeg: 158
}

/** Below this knee angle, with the knee down at or below the hips, the movement is a knee push-up. */
const KNEE_PUSH_UP_MAX_DEG = 140
/** Legs hidden behind the body (camera in front) are a guess, so they get this much more room (degrees). */
const HIDDEN_LEGS_SLACK_DEG = 16
/** The body line reads the feet too. Kept small: a loose line lets half lockouts teach the full height (see LiftTracker). */
const HIDDEN_LINE_SLACK_DEG = 8
const LEGS_SEEN_VISIBILITY = 0.5

export const pushUp: ExerciseDefinition = {
  id: 'push_up',
  name: 'Push-ups',
  beta: false,
  view: 'side',
  turnedRatio: 1,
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
    // Not the legs: from the front they hide behind you, and the 3D pose still knows whether they are straight.
    return [j.shoulder, j.elbow, j.wrist, j.hip]
  },

  primaryJoints(side) {
    const j = SIDE_JOINTS[side]
    return [j.shoulder, j.elbow, j.wrist]
  },

  primary(frame, side) {
    const p = sidePoints(frame, side)
    return angleDeg(p.shoulder, p.elbow, p.wrist)
  },

  lift: PUSH_UP_LIFT,
  bothArms: true,

  extraSignals(frame, side) {
    const p = sidePoints(frame, side)
    return {
      bodyIncline: inclinationDeg(p.shoulder, p.ankle),
      bodyLine: angleDeg(p.shoulder, p.hip, p.ankle),
      knee: angleDeg(p.hip, p.knee, p.ankle)
    }
  },

  gates(frame, side, th): GateResult[] {
    const flat = sidePoints(frame, side)
    const p = bodyPoints(frame, side)
    // Whole-body inclination (shoulder→ankle) is unaffected by sagging or piked hips.
    const body = inclination3Deg(p.shoulder, p.ankle)
    const horizontal = body <= th.inclineMaxDeg
    const wristDrop = flat.wrist.y - flat.shoulder.y
    const knee = angle3Deg(p.hip, p.knee, p.ankle)
    const bodyLine = angle3Deg(p.shoulder, p.hip, p.ankle)
    const hipOffset = offsetBelowLine(p.shoulder, p.ankle, p.hip)
    const legsSeen = (frame.landmarks?.[SIDE_JOINTS[side].knee]?.visibility ?? 0) >= LEGS_SEEN_VISIBILITY
    const kneeMin = th.kneeStraightMin - (legsSeen ? 0 : HIDDEN_LEGS_SLACK_DEG)
    const lineMin = th.bodyLineMin - (legsSeen ? 0 : HIDDEN_LINE_SLACK_DEG)
    const kneeDown = horizontal && knee < KNEE_PUSH_UP_MAX_DEG && p.knee.y >= p.hip.y
    return [
      { id: 'body_horizontal', label: 'Body near horizontal', pass: horizontal, value: body, threshold: th.inclineMaxDeg, unit: '°', reason: 'not_in_position' },
      { id: 'hands_below_shoulders', label: 'Hands below shoulders', pass: wristDrop > 0, value: wristDrop, threshold: 0, unit: '', reason: 'not_in_position' },
      {
        // Only call it a knee push-up when the knee is clearly bent and down; a slightly soft knee or a
        // wobbly far leg is just "straighten your legs".
        id: 'legs_straight', label: 'Legs straight', pass: knee >= kneeMin, value: knee, threshold: kneeMin, unit: '°',
        reason: kneeDown ? 'other_exercise' : 'not_in_position', ...(kneeDown ? { suggest: 'knee_push_up' } : {})
      },
      {
        id: 'body_line', label: 'Body in a straight line', pass: bodyLine >= lineMin, value: bodyLine, threshold: lineMin, unit: '°', guess: !legsSeen,
        reason: !horizontal ? 'not_in_position' : hipOffset > 0 ? 'hips_sagging' : 'hips_piking'
      }
    ]
  }
}
