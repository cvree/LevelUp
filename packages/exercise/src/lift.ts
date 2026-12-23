import type { PoseFrame, Side } from '@readyup/pose-types'

/**
 * Depth from height, as a second opinion on the joint angle.
 *
 * A flat picture can't see an elbow that bends toward the camera: the arm still looks straight at the bottom of a
 * push-up. How far your shoulders dropped toward your hands doesn't have that problem. Up and down look the same from
 * the side, the front and everywhere between. So each exercise can also say how high the body is, and this turns that
 * into the joint angle it corresponds to, compared with your own height at the top.
 */
export interface LiftDefinition {
  /** Height that shrinks as you go down, in pixels (push-ups: shoulders above hands). */
  height(frame: PoseFrame, side: Side): number
  /** Share of full height → joint angle in degrees. Ascending pairs, measured on side-on clips of real people. */
  curve: ReadonlyArray<readonly [share: number, deg: number]>
  /** How much of the final angle comes from height; the rest is the joint itself. */
  weight: number
  /** Joint angle from which a frame may teach the full height, so half reps can't pass themselves off as the top. */
  straightDeg: number
  /** 3D joint angle that is certainly straight. Held there, the current height is the full height: you or the camera moved. */
  relearnDeg: number
}

/** The learned full height fades by this share per second while you are at the top. Slow, so a
 * tired half lockout can't quietly become the new top. */
const FADE_PER_SEC = 0.005
/** How fast the full height moves to the current one while the joint is certainly straight (seconds). */
const RELEARN_SEC = 0.6
/** Frames whose median is the height: one bad frame never teaches anything. */
const WINDOW = 3

export function angleFromShare(curve: LiftDefinition['curve'], share: number): number {
  const first = curve[0]!
  if (share <= first[0]) return first[1]
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i]!
    if (share <= x1) {
      const [x0, y0] = curve[i - 1]!
      return y0 + ((share - x0) / (x1 - x0)) * (y1 - y0)
    }
  }
  return curve[curve.length - 1]![1]
}

/** Adds a value to the last few and returns their median. */
function median(recent: number[], v: number): number {
  recent.push(v)
  if (recent.length > WINDOW) recent.shift()
  return [...recent].sort((a, b) => a - b)[recent.length >> 1]!
}

export class LiftTracker {
  private full: number | null = null
  private recent: number[] = []
  private recentStraight: number[] = []
  private recentDeep: number[] = []
  private lastT: number | null = null
  /** Frames in a row that were allowed to teach. The medians still hold older frames until this reaches WINDOW. */
  private inPosition = 0

  constructor(private readonly def: LiftDefinition) {}

  reset(): void {
    this.full = null
    this.recent = []
    this.recentStraight = []
    this.recentDeep = []
    this.lastT = null
    this.inPosition = 0
  }

  /**
   * @param joint the joint angle in the picture
   * @param deep the joint angle in 3D (the same as `joint` when there is no 3D pose)
   * @param teach whether this frame may update the full height (in position)
   * @returns the angle to count with: the joint alone until a top has been seen, then both
   */
  update(frame: PoseFrame, side: Side, joint: number, deep: number, teach: boolean): number {
    const h = median(this.recent, this.def.height(frame, side))
    const steady = median(this.recentStraight, Math.max(joint, deep))
    const steadyDeep = median(this.recentDeep, deep)
    const dt = this.lastT === null ? 0 : Math.max(0, frame.t - this.lastT) / 1000
    this.lastT = frame.t
    this.inPosition = teach ? this.inPosition + 1 : 0
    if (this.inPosition >= WINDOW && h > 0 && steady >= this.def.straightDeg) {
      if (this.full === null || h > this.full) this.full = h
      else if (steadyDeep >= this.def.relearnDeg) this.full += (h - this.full) * Math.min(1, dt / RELEARN_SEC)
      else this.full = Math.max(h, this.full * (1 - FADE_PER_SEC * Math.min(1, dt)))
    }
    const seen = (joint + deep) / 2
    if (this.full === null) return seen
    const byHeight = angleFromShare(this.def.curve, h / this.full)
    return seen * (1 - this.def.weight) + byHeight * this.def.weight
  }
}
