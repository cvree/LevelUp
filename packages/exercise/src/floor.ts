import type { PoseFrame, Side } from '@readyup/pose-types'

/** What to correct, for an exercise done lying on the floor. Angles are the back's: flat on the floor is `flatDeg`. */
export interface FloorDefinition {
  /** The angle that lying flat reads with a level camera, and the largest one a body on the floor can have. */
  flatDeg: number
  /** How far the back points toward or away from the camera: 0 side-on, 1 straight at it. */
  turned(frame: PoseFrame, side: Side): number
}

/** Most camera tilt that is corrected. Past this the picture is too odd to trust. */
const MAX_BELOW_DEG = 25
const MAX_ABOVE_DEG = 35
/** How fast the tilt is learned while lying flat (seconds). Quick up, slow down: a fast set is only flat for a moment. */
const LEARN_SEC = 0.15
const FORGET_SEC = 2
/** Lying still: the angle stays within this range for this long. */
const STILL_DEG = 6
const STILL_MS = 1000
/** The angle is averaged over about this long before it is judged still, so tracking noise doesn't look like movement (ms). */
const CALM_MS = 150
/** Sitting up never has to read closer to upright than this (degrees above flat). A tilted camera can't show more. */
const UPRIGHT_DEG = 75

/**
 * How far the camera is tilted, learned from lying flat.
 *
 * 3D joints come out along the camera's axes, not the floor's, so a tilted camera shifts every reading.
 *
 * - **Shoulders read below the hips.** They can't go through the floor, so that part is certainly the camera.
 * - **Shoulders read above the hips.** A camera on a desk, looking down at your feet, does this, and so does a back
 *   that really is off the floor. It is only believed while you lie still between reps, and only as much as a camera
 *   can cause: nothing side-on, more the further you are turned. If you then lie flatter, it shrinks.
 */
export class FloorTracker {
  private tilt = 0
  private still: { mean: number; min: number; max: number; since: number } | null = null
  private lastT: number | null = null

  constructor(private readonly flatDeg: number) {}

  reset(): void {
    this.tilt = 0
    this.still = null
    this.lastT = null
  }

  /**
   * @param deg the measured angle
   * @param turned see FloorDefinition
   * @param waiting not in a rep: the only time a raised back can be taken for the camera
   * @param top the angle that counts as lying back
   * @param bottom the angle that counts as sitting up
   * @param calm no measured joint has just jumped about: only then is a raised back judged
   * @param stuck waiting for you to lie flat: a tilt learned too large may be what's in the way, so it fades
   */
  update(deg: number, t: number, turned: number, waiting: boolean, top: number, bottom: number, calm: boolean, stuck: boolean): number {
    const dt = this.lastT === null ? 0 : Math.max(0, t - this.lastT) / 1000
    this.lastT = t
    const off = deg - this.flatDeg
    if (waiting && calm) this.learnRaised(off, t, dt, turned)
    else this.still = null
    if (off > this.tilt && this.tilt < 0) {
      this.tilt = Math.min(0, this.tilt + (off - this.tilt) * Math.min(1, dt / LEARN_SEC))
    } else if (this.tilt >= 0 && (deg - this.tilt >= top || (stuck && deg >= top))) {
      const seen = Math.min(MAX_BELOW_DEG, Math.max(0, off))
      this.tilt += (seen - this.tilt) * Math.min(1, dt / (seen > this.tilt ? LEARN_SEC : FORGET_SEC))
    }
    if (this.tilt >= 0) return Math.min(this.flatDeg, deg - this.tilt)
    const above = -this.tilt
    const needed = this.flatDeg - bottom
    const shown = Math.min(needed + above, Math.max(UPRIGHT_DEG, above + 1)) - above
    return Math.min(this.flatDeg, this.flatDeg + (off - this.tilt) * (needed / shown))
  }

  private learnRaised(off: number, t: number, dt: number, turned: number): void {
    const mean = this.still ? this.still.mean + (off - this.still.mean) * Math.min(1, (dt * 1000) / CALM_MS) : off
    const min = Math.min(this.still?.min ?? mean, mean)
    const max = Math.max(this.still?.max ?? mean, mean)
    if (!this.still || max - min > STILL_DEG) {
      this.still = { mean, min: mean, max: mean, since: t }
      return
    }
    this.still = { mean, min, max, since: this.still.since }
    if (t - this.still.since < STILL_MS || mean >= 0 || this.tilt !== 0) return
    const most = MAX_ABOVE_DEG * turned * turned
    // Further up than the camera explains: you aren't lying down yet.
    if (-mean <= most + STILL_DEG) this.tilt = Math.max(-most, mean)
  }
}
