import { LM, SIDE_JOINTS, type PoseFrame, type Side } from '@readyup/pose-types'
import { meanVisibility, turnRatio } from './side'
import type { ExerciseDefinition } from './types'

export type SetupCheckId = 'in_frame' | 'head' | 'distance' | 'angle' | 'lighting'

export interface SetupCheck {
  id: SetupCheckId
  label: string
  pass: boolean
  /** Passing, but worth improving: counting works, it could just be more reliable. Never blocks the set. */
  advice?: boolean
  /** One specific change to make, or a short confirmation when passing. */
  hint: string
}

/**
 * Setup is never stricter than the counter. Only what would stop reps from being counted blocks the set:
 * a required joint the tracker can't see, no head, or facing the camera for a side-on exercise. Framing,
 * distance and light are advice.
 */
export function setupReady(checks: readonly SetupCheck[] | null): boolean {
  return !!checks && checks.length > 0 && checks.every((c) => c.pass)
}

export interface SetupInput {
  frame: PoseFrame
  def: ExerciseDefinition
  /** Mean frame brightness 0–255, measured from a small downscaled copy of the frame (never stored). */
  luma: number | null
  minVisibility: number
}

const FRIENDLY: Record<string, string> = { shoulder: 'shoulders', elbow: 'elbows', wrist: 'hands', hip: 'hips', knee: 'knees', ankle: 'feet' }
const MARGIN = 0.03
const DARK_LUMA = 45

function bestSide(frame: PoseFrame, def: ExerciseDefinition): Side {
  return meanVisibility(frame, def.requiredJoints('left')) >= meanVisibility(frame, def.requiredJoints('right')) ? 'left' : 'right'
}

/**
 * Camera placement checks for an exercise, from one frame. Pure and cheap, so it can run every
 * frame. The pose model card puts people farther than ~4 m and frames without the head out of
 * scope, so both are checked.
 */
export function setupChecks(input: SetupInput): SetupCheck[] {
  const { frame, def, luma, minVisibility } = input
  const lighting: SetupCheck = luma === null
    ? { id: 'lighting', label: 'Lighting', pass: true, hint: 'Not measured' }
    : luma < DARK_LUMA
      ? { id: 'lighting', label: 'Lighting', pass: true, advice: true, hint: "A bit dark. Counting works, but a light in front of you helps." }
      : { id: 'lighting', label: 'Lighting', pass: true, hint: 'Bright enough' }

  const lms = frame.landmarks
  if (!lms) {
    return [
      { id: 'in_frame', label: 'In frame', pass: false, hint: 'Step into view so your whole body is in the picture.' },
      { id: 'head', label: 'Head visible', pass: false, hint: 'Waiting to see you.' },
      { id: 'distance', label: 'Distance', pass: false, hint: 'Waiting to see you.' },
      { id: 'angle', label: 'Angle', pass: false, hint: 'Waiting to see you.' },
      lighting
    ]
  }

  const side = bestSide(frame, def)
  const names = Object.entries(SIDE_JOINTS[side]) as Array<[string, number]>
  const required = new Set(def.requiredJoints(side))
  // Same rule as the counter: a joint is usable when the tracker is confident about it, even if it sits at
  // (or just past) the edge of the picture. Edge joints are only advice.
  const missing: string[] = []
  const edge: string[] = []
  for (const [name, idx] of names) {
    if (!required.has(idx)) continue
    const l = lms[idx]
    const word = FRIENDLY[name] ?? name
    if (!l || l.visibility < minVisibility) missing.push(word)
    else if (l.x < MARGIN || l.x > 1 - MARGIN || l.y < MARGIN || l.y > 1 - MARGIN) edge.push(word)
  }
  const fix = (parts: string[]): string => (parts.includes('feet') || parts.includes('hands') ? 'Tilt the camera down a little or move it back.' : 'Move the camera back a little.')
  const inFrame: SetupCheck = missing.length > 0
    ? { id: 'in_frame', label: 'In frame', pass: false, hint: `I can't see your ${missing.join(' or ')}. ${fix(missing)}` }
    : edge.length > 0
      ? { id: 'in_frame', label: 'In frame', pass: true, advice: true, hint: `Your ${edge.join(' and ')} ${edge.length > 1 || edge[0]!.endsWith('s') ? 'are' : 'is'} at the edge. Good enough to count. ${fix(edge)}` }
      : { id: 'in_frame', label: 'In frame', pass: true, hint: 'Everything I need is in view' }

  const headVis = Math.max(lms[LM.NOSE]?.visibility ?? 0, lms[LM.LEFT_EAR]?.visibility ?? 0, lms[LM.RIGHT_EAR]?.visibility ?? 0)
  const head: SetupCheck = headVis >= 0.5
    ? { id: 'head', label: 'Head visible', pass: true, hint: 'Your head is in view' }
    : { id: 'head', label: 'Head visible', pass: false, hint: 'Make sure your head is in the picture too. Tracking needs it.' }

  // Body extent across the frame, from the visible body landmarks. With a typical webcam field of
  // view, a body in a plank ~4 m away (the model's stated limit) spans roughly 30% of the width.
  let minX = 1, maxX = 0, minY = 1, maxY = 0, seen = 0
  for (let i = 11; i < 33; i++) {
    const l = lms[i]
    if (!l || l.visibility < 0.5) continue
    seen++
    minX = Math.min(minX, l.x); maxX = Math.max(maxX, l.x); minY = Math.min(minY, l.y); maxY = Math.max(maxY, l.y)
  }
  const span = seen ? Math.max(maxX - minX, maxY - minY) : 0
  const distance: SetupCheck = span > 0.92
    ? { id: 'distance', label: 'Distance', pass: true, advice: true, hint: 'You fill the whole picture. A step back makes counting steadier.' }
    : span < 0.3
      ? { id: 'distance', label: 'Distance', pass: true, advice: true, hint: 'You look far away. Moving a little closer (within about 4 m) helps.' }
      : { id: 'distance', label: 'Distance', pass: true, hint: `You fill about ${Math.round(span * 100)}% of the picture` }

  // Side-on check: in a side view both shoulders overlap horizontally.
  let angle: SetupCheck = { id: 'angle', label: 'Angle', pass: true, hint: 'Good angle' }
  const ratio = turnRatio(frame, side)
  if (ratio !== null) {
    // Exercises that also read depth from height count from any side, so the angle is only ever advice for them.
    if (!def.lift && ratio > (def.view === 'side' ? 1 : 0.9)) {
      angle = { id: 'angle', label: 'Angle', pass: false, hint: def.view === 'side' ? 'Turn so your side faces the camera.' : 'Turn a little so the camera sees you from the side or at an angle.' }
    } else if (def.floor && ratio > 0.6) {
      angle = { id: 'angle', label: 'Angle', pass: true, advice: true, hint: 'Lie flat and still for a second so I can find the floor. A side view is even steadier.' }
    } else if (def.turnedRatio !== null && ratio > def.turnedRatio) {
      angle = { id: 'angle', label: 'Angle', pass: true, advice: true, hint: 'You face the camera. Counting works, and a side view is even steadier.' }
    } else {
      angle = { id: 'angle', label: 'Angle', pass: true, hint: def.view === 'side' && ratio <= 0.6 ? 'Side-on, good' : 'Good angle' }
    }
  }
  return [inFrame, head, distance, angle, lighting]
}

/**
 * Hands-free start: once setup is ready, holding still in position for `holdMs` starts the set, so nobody has
 * to get up from a plank to press a button. A blip shorter than `graceMs` (one bad tracking frame) doesn't
 * restart the countdown; a real change does.
 */
export class HoldToStart {
  private since: number | null = null
  private badSince: number | null = null

  constructor(readonly holdMs = 2000, readonly graceMs = 600) {}

  /** Returns ms left (null when not counting down); 0 means start now. */
  update(t: number, ready: boolean): number | null {
    if (ready) {
      this.badSince = null
      this.since ??= t
    } else if (this.since !== null) {
      this.badSince ??= t
      if (t - this.badSince > this.graceMs) this.reset()
    }
    return this.since === null ? null : Math.max(0, this.holdMs - (t - this.since))
  }

  reset(): void {
    this.since = null
    this.badSince = null
  }
}
