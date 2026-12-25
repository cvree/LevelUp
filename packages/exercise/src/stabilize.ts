import { LM, type Landmark, type PoseFrame } from '@readyup/pose-types'
import { OneEuroFilter, type OneEuroParams } from './one-euro'

/**
 * Steadies the pose before anything reads it: the counter and the bones on screen see the same body.
 *
 * Pose models glitch. For a frame or two a knee lands on the other knee, an elbow jumps across the
 * picture, or the whole skeleton snaps onto a chair. Read raw, one such frame can fake the top of a
 * rep in the middle of the bottom, and the next real top then counts a second time. Drawn raw, the
 * bones shake and flicker. This does three things, in order:
 *
 * 1. **Throws out impossible jumps.** A joint that moves faster than a body can (relative to the
 *    person's own torso, so it works near or far from the camera) keeps its last position for up to
 *    `maxHoldFrames` frames. If it is still "jumping" after that, it was real and is accepted.
 *    When most of the body jumps at once and stays there, the person was re-found: the filter
 *    restarts and `reacquired` is set so a rep in progress can be voided rather than finished.
 * 2. **Smooths each joint** with a One-Euro filter: very steady when you hold still, little lag
 *    when you move fast.
 * 3. **Smooths visibility**, so a joint near the cut-off doesn't flicker between seen and hidden.
 *
 * Nothing here can create a rep: it only removes movement a body can't make.
 */
export interface StabilizerOptions {
  /** Joint speed above which a single-frame move counts as a glitch, in torso lengths per second. */
  maxTorsoPerSec: number
  /** How many frames in a row a glitching joint may be held at its last position. */
  maxHoldFrames: number
  /** Share of the main joints that must jump together to count as the whole body being re-found. */
  bodyJumpShare: number
  /** A gap with no person longer than this restarts the filter (ms). */
  resetAfterMs: number
  /** Visibility smoothing: weight of the newest value. */
  visibilityAlpha: number
  /**
   * Position smoothing, or null for none. The counter uses none (its angle has its own light filter,
   * and lag would blur the top and bottom of fast reps); the bones on screen use it.
   */
  position: OneEuroParams | null
}

/** For counting: glitches out, no extra lag. */
export const COUNTING_STABILIZER: StabilizerOptions = {
  maxTorsoPerSec: 14,
  maxHoldFrames: 3,
  bodyJumpShare: 0.6,
  resetAfterMs: 500,
  visibilityAlpha: 0.35,
  position: null
}

/** For drawing: glitches out, steady while you hold still, and close behind you when you move. Positions are normalized
 * (0–1), so beta is large. Chosen on clips of real people: half the trail of a softer filter, as still at rest. */
export const DISPLAY_STABILIZER: StabilizerOptions = {
  ...COUNTING_STABILIZER,
  position: { minCutoff: 1.0, beta: 20, dCutoff: 3.0 }
}

export interface StabilizedFrame {
  frame: PoseFrame
  /** The person was found again after a gap or a whole-body jump. A rep in progress must not finish across this. */
  reacquired: boolean
  /** Joints held at their last position on this frame because they jumped impossibly far. */
  held: number
  /**
   * Joints that settled somewhere a body couldn't have moved them to: the model changed its mind. A rep measured on
   * one of these can't be trusted, so it shouldn't finish.
   */
  relocated: number[]
  /** Joints that were held on this frame or are just back from being held: fine to follow, too shaky to learn from. */
  shaky: number[]
}

/** The joints that carry the body. Hands, feet and face follow these. */
const MAIN = [
  LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_ELBOW, LM.RIGHT_ELBOW, LM.LEFT_WRIST, LM.RIGHT_WRIST,
  LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_KNEE, LM.RIGHT_KNEE, LM.LEFT_ANKLE, LM.RIGHT_ANKLE
] as const

interface JointState {
  fx: OneEuroFilter | null
  fy: OneEuroFilter | null
  fz: OneEuroFilter | null
  out: Landmark
  holds: number
  /** When `out` was last a real reading. */
  at: number
  /** Frames in a row this joint has moved believably since it was (re)placed. */
  settled: number
}

/** Torso length in pixels (shoulder midpoint to hip midpoint), or shoulder width when side on and folded. */
export function torsoPx(lms: readonly Landmark[], width: number, height: number): number {
  const p = (i: number): { x: number; y: number } => ({ x: lms[i]!.x * width, y: lms[i]!.y * height })
  const mid = (a: number, b: number): { x: number; y: number } => {
    const pa = p(a)
    const pb = p(b)
    return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }
  }
  const s = mid(LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER)
  const h = mid(LM.LEFT_HIP, LM.RIGHT_HIP)
  const torso = Math.hypot(s.x - h.x, s.y - h.y)
  const ls = p(LM.LEFT_SHOULDER)
  const rs = p(LM.RIGHT_SHOULDER)
  const shoulders = Math.hypot(ls.x - rs.x, ls.y - rs.y)
  // Never let a folded or edge-on torso make every move look impossibly fast.
  return Math.max(torso, shoulders, Math.min(width, height) * 0.08)
}

/** A freshly placed joint has no history to defend: until it settles, a jump replaces it instead of being held back. */
const SETTLED_FRAMES = 1

export class PoseStabilizer {
  private joints: JointState[] | null = null
  private lastT: number | null = null
  private lastSeenT: number | null = null
  private bodyJumpFrames = 0

  constructor(private readonly opts: StabilizerOptions = COUNTING_STABILIZER) {}

  reset(): void {
    this.joints = null
    this.lastT = null
    this.lastSeenT = null
    this.bodyJumpFrames = 0
  }

  update(frame: PoseFrame): StabilizedFrame {
    const raw = frame.landmarks
    if (!raw) {
      // Nobody this frame: pass that on honestly. A long gap starts the next pose fresh.
      if (this.lastSeenT !== null && frame.t - this.lastSeenT > this.opts.resetAfterMs) this.joints = null
      return { frame, reacquired: false, held: 0, relocated: [], shaky: [] }
    }
    const gapReset = this.lastSeenT !== null && frame.t - this.lastSeenT > this.opts.resetAfterMs
    // The same moment twice (a repeated camera frame) says nothing new.
    if (this.joints && frame.t === this.lastT) return { frame: this.emit(frame), reacquired: false, held: 0, relocated: [], shaky: [] }
    if (!this.joints || gapReset || this.lastT === null || frame.t < this.lastT) {
      const reacquired = this.joints !== null || gapReset
      this.start(frame)
      return { frame: this.emit(frame), reacquired, held: 0, relocated: [], shaky: [] }
    }

    const prev = this.joints
    const scale = torsoPx(prev.map((j) => j.out), frame.width, frame.height)
    const pxPerSec = this.opts.maxTorsoPerSec * scale
    const jumped = raw.map((l, i) => {
      const { out: o, at } = prev[i]!
      // Measured from the last real reading: a joint that was held had that long to get here.
      return Math.hypot((l.x - o.x) * frame.width, (l.y - o.y) * frame.height) > (pxPerSec * (frame.t - at)) / 1000
    })

    const mainJumps = MAIN.filter((i) => jumped[i]).length
    if (mainJumps >= Math.ceil(MAIN.length * this.opts.bodyJumpShare)) {
      // Most of the body moved impossibly far at once: either a one-off glitch, or a new lock-on.
      this.bodyJumpFrames += 1
      if (this.bodyJumpFrames > this.opts.maxHoldFrames) {
        this.start(frame)
        return { frame: this.emit(frame), reacquired: true, held: 0, relocated: [], shaky: [] }
      }
      this.lastT = frame.t
      this.lastSeenT = frame.t
      for (const j of prev) j.out = { ...j.out, visibility: j.out.visibility * (1 - this.opts.visibilityAlpha) }
      return { frame: this.emit(frame), reacquired: false, held: prev.length, relocated: [], shaky: [] }
    }
    this.bodyJumpFrames = 0

    let held = 0
    const relocated: number[] = []
    const shaky: number[] = []
    const va = this.opts.visibilityAlpha
    for (let i = 0; i < prev.length; i++) {
      const j = prev[i]!
      const l = raw[i]!
      if (jumped[i] || j.holds > 0) shaky.push(i)
      const vis = j.out.visibility + (l.visibility - j.out.visibility) * va
      if (jumped[i] && j.settled >= SETTLED_FRAMES && j.holds < this.opts.maxHoldFrames) {
        j.holds += 1
        held += 1
        // Held joints fade a little, so a joint that keeps glitching drops out of view rather than lying.
        j.out = { ...j.out, visibility: Math.min(vis, j.out.visibility) }
        continue
      }
      if (jumped[i]) {
        // It kept going: that was real movement. Restart this joint's filter at the new place.
        j.fx?.reset()
        j.fy?.reset()
        j.fz?.reset()
        relocated.push(i)
        j.settled = 0
      } else j.settled += 1
      j.holds = 0
      j.at = frame.t
      j.out = {
        x: j.fx ? j.fx.filter(l.x, frame.t) : l.x,
        y: j.fy ? j.fy.filter(l.y, frame.t) : l.y,
        z: j.fz ? j.fz.filter(l.z, frame.t) : l.z,
        visibility: vis
      }
    }
    this.lastT = frame.t
    this.lastSeenT = frame.t
    return { frame: this.emit(frame), reacquired: false, held, relocated, shaky }
  }

  private start(frame: PoseFrame): void {
    const p = this.opts.position
    this.joints = frame.landmarks!.map((l) => {
      const f = (v: number): OneEuroFilter | null => {
        if (!p) return null
        const o = new OneEuroFilter(p)
        o.filter(v, frame.t)
        return o
      }
      return { fx: f(l.x), fy: f(l.y), fz: f(l.z), out: { ...l }, holds: 0, at: frame.t, settled: 0 }
    })
    this.lastT = frame.t
    this.lastSeenT = frame.t
    this.bodyJumpFrames = 0
  }

  private emit(frame: PoseFrame): PoseFrame {
    return { t: frame.t, width: frame.width, height: frame.height, landmarks: this.joints ? this.joints.map((j) => ({ ...j.out })) : null, world: frame.world ?? null }
  }
}
