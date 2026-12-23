import { LANDMARK_NAMES, type Landmark, type PoseFrame } from '@readyup/pose-types'
import { messageFor } from './messages'
import { EXERCISE_NAMES } from './names'
import { OneEuroFilter } from './one-euro'
import { SideSelector, meanVisibility, turnRatio } from './side'
import { PoseStabilizer } from './stabilize'
import type {
  CounterSnapshot, ExerciseDefinition, GateResult, Phase, ReasonCode, RepEvent, RepMetrics, Signals, Thresholds
} from './types'

interface Attempt {
  start: number
  min: number
  max: number
  visSum: number
  visN: number
  /**
   * The way back up was seen: at least one frame between the bottom and the top. A joint can't teleport from bent
   * to straight, so without one the "rep" was a tracking jump.
   */
  sawWayUp: boolean
}

/** Tracks movement while not in a countable state, so we can explain why it didn't count. */
interface Shadow {
  sawTop: boolean
  sawBottom: boolean
  start: number
  min: number
  max: number
  /** Highest angle since the last bottom (for partial-lockout detection). */
  peakAfterBottom: number
}

const MID_REP: ReadonlySet<Phase> = new Set(['descending', 'bottom', 'ascending'])

/**
 * Frames in a row a threshold must hold before the phase changes. One frame past the line is never a
 * top or a bottom: that is how a glitch fakes a rep, and how one rep gets counted twice.
 */
export const DWELL_FRAMES = 2

/** A hold counts as "still" while the angle stays within this band (degrees)... */
const STILL_BAND_DEG = 6
/** ...for at least this long (ms). Used to learn what straight arms look like from this camera. */
const STILL_MS = 400
/** How far under your own straight-arm angle the top line sits (degrees). */
const LOCKOUT_MARGIN_DEG = 5

/** How long the camera angle is averaged over before it counts as turned (ms). */
const TURN_SETTLE_MS = 800

const FRIENDLY_JOINT: Record<string, string> = {
  SHOULDER: 'shoulder', ELBOW: 'elbow', WRIST: 'wrist', HIP: 'hips', KNEE: 'knee', ANKLE: 'feet'
}

function friendlyJoint(index: number): string {
  const name = LANDMARK_NAMES[index] ?? ''
  const base = name.replace(/^[LR]_/, '')
  return FRIENDLY_JOINT[base] ?? base.toLowerCase()
}

function freshShadow(t: number): Shadow {
  return { sawTop: false, sawBottom: false, start: t, min: Infinity, max: -Infinity, peakAfterBottom: -Infinity }
}

/**
 * Exercise-agnostic rep counter. A rep counts only on a complete top → bottom → top cycle,
 * in a plausible position, with the required joints visible, within the allowed duration.
 * Every attempt that doesn't count produces an event with a reason.
 */
export class RepCounter {
  private th: Thresholds
  private phase: Phase = 'waiting'
  private count = 0
  private readonly sides: SideSelector
  private readonly filter = new OneEuroFilter()
  private lostSince: number | null = null
  private gateFailSince: number | null = null
  private lastTopT = 0
  private attempt: Attempt | null = null
  private ascendMax = -Infinity
  private shadow: Shadow = freshShadow(0)
  private readonly stabilizer = new PoseStabilizer()
  /** Frames in a row at or past the line the current phase is waiting for. */
  private dwell = 0
  /** The current still stretch, for learning the person's own lockout. */
  private still: { since: number; anchor: number; max: number } | null = null
  /** The last few still holds at the top (degrees), newest last. */
  private plateaus: number[] = []

  constructor(private readonly def: ExerciseDefinition, thresholds?: Partial<Thresholds>) {
    this.th = { ...def.defaultThresholds, ...thresholds }
    this.sides = new SideSelector((side) => def.requiredJoints(side))
  }

  get thresholds(): Thresholds {
    return { ...this.th }
  }

  get exercise(): ExerciseDefinition {
    return this.def
  }

  setThresholds(partial: Partial<Thresholds>): void {
    this.th = { ...this.th, ...partial }
  }

  resetThresholds(): void {
    this.th = { ...this.def.defaultThresholds }
  }

  /**
   * The angle that counts as the top right now. Usually `th.top`. When the exercise allows it
   * (`topFloor` below `top`), it follows the straightest still hold the person has shown this set,
   * because a camera low on the floor or off to one side makes straight arms read 135–145°. It never
   * drops below `topFloor`, and it is learned only from still holds in position, so pumping half reps
   * can't teach it anything.
   */
  get effectiveTop(): number {
    const th = this.th
    if (th.topFloor >= th.top) return th.top
    const seen = [...this.plateaus, ...(this.still && this.still.anchor >= th.topFloor && this.lastT - this.still.since >= STILL_MS ? [this.still.max] : [])]
    if (seen.length === 0) return th.top
    return Math.max(th.topFloor, Math.min(th.top, Math.max(...seen) - LOCKOUT_MARGIN_DEG))
  }

  private lastT = 0
  /** Smoothed `turnRatio`, over about a second. */
  private turn: { v: number; t: number; since: number } | null = null

  private get turned(): boolean {
    const limit = this.def.turnedRatio
    return limit !== null && this.turn !== null && this.turn.t - this.turn.since >= TURN_SETTLE_MS && this.turn.v > limit
  }

  private trackTurn(ratio: number | null, t: number): void {
    if (ratio === null) return
    const c = this.turn
    // A folded torso can make the ratio explode for a frame; cap it so it can't dominate the average.
    const r = Math.min(ratio, 2)
    if (!c || t - c.t > TURN_SETTLE_MS) this.turn = { v: r, t, since: t }
    else {
      c.v += (r - c.v) * Math.min(1, (t - c.t) / TURN_SETTLE_MS)
      c.t = t
    }
  }

  /** Clears count, phase and history. Keeps thresholds. */
  reset(): void {
    this.phase = 'waiting'
    this.count = 0
    this.sides.reset()
    this.filter.reset()
    this.lostSince = null
    this.gateFailSince = null
    this.attempt = null
    this.ascendMax = -Infinity
    this.shadow = freshShadow(0)
    this.stabilizer.reset()
    this.dwell = 0
    this.still = null
    this.plateaus = []
    this.turn = null
  }

  /**
   * The input stopped (camera unplugged, source switched). A rep in progress is voided so it can't
   * be completed across the gap. Returns the event, if any.
   */
  interrupt(t: number): RepEvent | null {
    const events: RepEvent[] = []
    if (MID_REP.has(this.phase)) this.emit(events, 'voided', 'camera_interrupted', t, this.attemptMetrics(t, this.sides.side))
    if (this.phase !== 'waiting') this.toWaiting(t)
    this.filter.reset()
    this.stabilizer.reset()
    this.still = null
    this.lostSince = null
    this.gateFailSince = null
    return events[0] ?? null
  }

  update(input: PoseFrame): CounterSnapshot {
    const events: RepEvent[] = []
    const t = input.t
    this.lastT = t

    // Everything below reads the steadied pose, never the raw one (see PoseStabilizer).
    const st = this.stabilizer.update(input)
    const frame = st.frame
    const side0 = this.sides.side
    const relocated = side0 !== null && this.def.requiredJoints(side0).some((j) => st.relocated.includes(j))
    if ((st.reacquired || relocated) && MID_REP.has(this.phase)) {
      // The model lost you and found you again (or locked on to something else). Don't finish a rep across it.
      this.emit(events, 'voided', 'tracking_lost', t, this.attemptMetrics(t, this.sides.side))
      this.toWaiting(t)
      this.filter.reset()
    }

    if (!frame.landmarks) return this.loss(t, events, [], 'no_person', null)

    const side = this.sides.update(frame, this.phase === 'waiting' || this.phase === 'top')
    if (!side) return this.loss(t, events, [], 'no_person', frame.landmarks)

    const required = this.def.requiredJoints(side)
    const missing = required.filter((j) => (frame.landmarks?.[j]?.visibility ?? 0) < this.th.minVisibility)
    if (missing.length > 0) return this.loss(t, events, missing.map(friendlyJoint), 'lost', frame.landmarks)

    if (this.lostSince !== null) {
      this.lostSince = null
      if (this.phase === 'waiting') this.filter.reset()
    }

    const raw = this.def.primary(frame, side)
    const s = this.filter.filter(raw, t)
    this.trackTurn(turnRatio(frame, side), t)
    const gates = this.def.gates(frame, side, this.th)
    const failing = gates.find((g) => !g.pass)
    const vis = meanVisibility(frame, required)

    let gatesOk = true
    if (failing) {
      this.gateFailSince ??= t
      gatesOk = t - this.gateFailSince < this.th.toleranceMs
    } else {
      this.gateFailSince = null
    }
    this.learnLockout(s, t, failing === undefined)

    if (this.attempt) {
      this.attempt.min = Math.min(this.attempt.min, s)
      this.attempt.max = Math.max(this.attempt.max, s)
      this.attempt.visSum += vis
      this.attempt.visN += 1
    }

    if (!gatesOk && failing) {
      this.outOfPosition(s, t, failing, side, vis, events)
    } else {
      this.step(s, raw, t, side, vis, events, failing !== undefined)
    }

    if (this.attempt && t - this.attempt.start > this.th.maxRepMs && MID_REP.has(this.phase)) {
      this.emit(events, 'rejected', 'too_slow', t, this.attemptMetrics(t, side))
      this.toWaiting(t)
    }

    const signals: Signals = { primary: s, primaryRaw: raw, extra: this.def.extraSignals(frame, side) }
    return this.snapshot(t, 'ok', [], signals, gates, events, frame.landmarks)
  }

  /** Remembers still holds near the top, in position, so the top line can match this camera's view of straight arms. */
  private learnLockout(s: number, t: number, inPosition: boolean): void {
    const th = this.th
    if (th.topFloor >= th.top) return
    const settled = (): void => {
      const c = this.still
      if (c && c.anchor >= th.topFloor && t - c.since >= STILL_MS) {
        this.plateaus.push(c.max)
        if (this.plateaus.length > 3) this.plateaus.shift()
      }
    }
    if (!inPosition) {
      settled()
      this.still = null
      return
    }
    const c = this.still
    if (c && Math.abs(s - c.anchor) <= STILL_BAND_DEG) {
      c.max = Math.max(c.max, s)
      return
    }
    settled()
    this.still = { since: t, anchor: s, max: s }
  }

  /** True once the condition has held for DWELL_FRAMES frames in a row. */
  private held(cond: boolean): boolean {
    this.dwell = cond ? this.dwell + 1 : 0
    return this.dwell >= DWELL_FRAMES
  }

  /**
   * @param failingNow a gate is failing on this frame but still within tolerance. A rep may
   *   neither start from nor finish at the top until every gate passes again.
   */
  private step(s: number, raw: number, t: number, side: CounterSnapshot['side'], vis: number, events: RepEvent[], failingNow: boolean): void {
    const th = this.th
    const top = this.effectiveTop
    switch (this.phase) {
      case 'waiting':
        if (this.held(s >= top && !failingNow)) {
          this.phase = 'top'
          this.dwell = 0
          this.lastTopT = t
          this.shadow = freshShadow(t)
        } else if (s < top) {
          this.trackPartialLockout(s, t, side, vis, events)
        }
        break
      case 'top':
        if (s < top - th.hysteresisDeg) {
          this.phase = 'descending'
          this.dwell = 0
          this.attempt = { start: this.lastTopT, min: s, max: top, visSum: vis, visN: 1, sawWayUp: false }
        } else {
          this.lastTopT = t
        }
        break
      case 'descending':
        if (this.held(s <= th.bottom)) {
          this.phase = 'bottom'
          this.dwell = 0
        } else if (s >= top) {
          const a = this.attempt
          if (a && a.min < top - th.noiseDipDeg) {
            // From an angle a full rep looks shallow, so "go lower" would be wrong advice.
            this.emit(events, 'rejected', this.turned ? 'camera_angle' : 'not_deep_enough', t, this.attemptMetrics(t, side))
          }
          this.backToTop(t)
        }
        break
      case 'bottom':
        this.noteWayUp(raw, top)
        if (s > th.bottom + th.hysteresisDeg) {
          this.phase = 'ascending'
          this.dwell = 0
          this.ascendMax = s
        }
        break
      case 'ascending':
        this.noteWayUp(raw, top)
        this.ascendMax = Math.max(this.ascendMax, s)
        if (s >= top && failingNow) {
          // Hold here: either the gate recovers (and the rep completes) or it fails for good.
          this.dwell = 0
        } else if (this.held(s >= top)) {
          const m = this.attemptMetrics(t, side)
          if (!this.attempt?.sawWayUp) {
            this.emit(events, 'voided', 'tracking_lost', t, m)
          } else if (m.durationMs < th.minRepMs) {
            this.emit(events, 'rejected', 'too_fast', t, m)
          } else {
            this.count += 1
            this.emit(events, 'counted', 'counted', t, m)
          }
          this.backToTop(t)
        } else if (s >= top) {
          // First frame at the top: wait for the next one to confirm it.
        } else if (s <= th.bottom) {
          this.phase = 'bottom'
          this.dwell = 0
        } else if (this.ascendMax - s > th.noiseDipDeg) {
          this.emit(events, 'rejected', 'no_lockout', t, this.attemptMetrics(t, side))
          this.toWaiting(t)
        }
        break
    }
  }

  private noteWayUp(raw: number, top: number): void {
    if (this.attempt && raw > this.th.bottom && raw < top) this.attempt.sawWayUp = true
  }

  /** Gates failing beyond tolerance: abandon any rep, and explain cycles done out of position. */
  private outOfPosition(s: number, t: number, failing: GateResult, side: CounterSnapshot['side'], vis: number, events: RepEvent[]): void {
    if (MID_REP.has(this.phase)) {
      this.emit(events, 'rejected', failing.reason, t, this.attemptMetrics(t, side), undefined, failing.suggest)
      this.toWaiting(t)
    } else if (this.phase === 'top') {
      this.toWaiting(t)
    }
    const sh = this.shadow
    sh.min = Math.min(sh.min, s)
    sh.max = Math.max(sh.max, s)
    if (s >= this.effectiveTop) {
      if (sh.sawBottom) {
        this.emit(events, 'rejected', failing.reason, t, {
          minAngle: sh.min, maxAngle: sh.max, durationMs: t - sh.start, side, meanVisibility: vis
        }, undefined, failing.suggest)
      }
      this.shadow = { ...freshShadow(t), sawTop: true, min: s, max: s }
    } else if (s <= this.th.bottom && sh.sawTop) {
      sh.sawBottom = true
    }
  }

  /** In position but never reached the top: explain repeated partial reps as missing lockout. */
  private trackPartialLockout(s: number, t: number, side: CounterSnapshot['side'], vis: number, events: RepEvent[]): void {
    const sh = this.shadow
    sh.min = Math.min(sh.min, s)
    sh.max = Math.max(sh.max, s)
    if (s <= this.th.bottom) {
      if (!sh.sawBottom) sh.start = t
      sh.sawBottom = true
      sh.peakAfterBottom = -Infinity
      return
    }
    if (!sh.sawBottom) return
    sh.peakAfterBottom = Math.max(sh.peakAfterBottom, s)
    if (sh.peakAfterBottom > this.th.bottom + this.th.hysteresisDeg && sh.peakAfterBottom - s > this.th.noiseDipDeg) {
      this.emit(events, 'rejected', 'no_lockout', t, {
        minAngle: sh.min, maxAngle: sh.peakAfterBottom, durationMs: t - sh.start, side, meanVisibility: vis
      })
      this.shadow = freshShadow(t)
    }
  }

  private loss(t: number, events: RepEvent[], missing: string[], kind: 'lost' | 'no_person', pose: Landmark[] | null): CounterSnapshot {
    this.lostSince ??= t
    let tracking: CounterSnapshot['tracking'] = 'holding'
    if (t - this.lostSince >= this.th.toleranceMs) {
      tracking = kind
      if (MID_REP.has(this.phase)) {
        this.emit(events, 'voided', 'tracking_lost', t, this.attemptMetrics(t, this.sides.side), missing)
      }
      if (this.phase !== 'waiting') this.toWaiting(t)
      this.filter.reset()
      this.gateFailSince = null
    }
    return this.snapshot(t, tracking, missing, { primary: null, primaryRaw: null, extra: {} }, [], events, pose)
  }

  private backToTop(t: number): void {
    this.phase = 'top'
    this.dwell = 0
    this.lastTopT = t
    this.attempt = null
    this.ascendMax = -Infinity
  }

  private toWaiting(t: number): void {
    this.phase = 'waiting'
    this.dwell = 0
    this.attempt = null
    this.ascendMax = -Infinity
    this.shadow = freshShadow(t)
  }

  private attemptMetrics(t: number, side: CounterSnapshot['side']): RepMetrics {
    const a = this.attempt
    return {
      minAngle: a ? a.min : NaN,
      maxAngle: a ? Math.max(a.max, this.ascendMax) : NaN,
      durationMs: a ? t - a.start : 0,
      side,
      meanVisibility: a && a.visN ? a.visSum / a.visN : 0
    }
  }

  private emit(
    events: RepEvent[], outcome: RepEvent['outcome'], reason: ReasonCode, t: number, metrics: RepMetrics, joints?: string[], suggest?: string
  ): void {
    const suggestName = suggest ? EXERCISE_NAMES[suggest] : undefined
    const message = messageFor(reason, metrics, {
      def: this.def, th: this.th, ...(joints ? { joints } : {}), ...(suggestName ? { suggestName } : {})
    })
    events.push({
      outcome, reason, message, t, count: this.count, metrics,
      ...(joints && joints.length ? { joints } : {}), ...(suggest ? { suggest } : {})
    })
  }

  private snapshot(
    t: number, tracking: CounterSnapshot['tracking'], missingJoints: string[], signals: Signals, gates: GateResult[], events: RepEvent[],
    pose: Landmark[] | null
  ): CounterSnapshot {
    return { t, phase: this.phase, side: this.sides.side, turned: this.turned, tracking, missingJoints, signals, gates, count: this.count, events, pose, top: this.effectiveTop }
  }
}
