import { LANDMARK_NAMES, type Landmark, type PoseFrame, type Side } from '@readyup/pose-types'
import { messageFor } from './messages'
import { EXERCISE_NAMES } from './names'
import { angle3Deg } from './geometry'
import { FloorTracker } from './floor'
import { LiftTracker } from './lift'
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
  /** When the model last put a joint somewhere it couldn't have moved to, after the bottom had been reached. */
  doubtSince: number | null
  /** The most the other arm bent, over the frames it was clearly seen (see `bothArms`). */
  far: { min: number; frames: number }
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

/** How long the camera angle is averaged over before it counts as turned (ms). */
const TURN_SETTLE_MS = 800

/** After a joint jumps at the bottom of a rep, nothing seen for this long can finish it: the pose is still settling (ms). */
const DOUBT_MS = 200

/** After a measured joint jumped about, this long passes before the pose may teach your full height, or show a dip (ms). */
const CALM_MS = 200

/** The far arm is judged only when it is this visible for this many frames, and gets this much room: it is seen worse. */
const FAR_VISIBILITY = 0.6
const FAR_FRAMES = 5
const FAR_SLACK_DEG = 40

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
  private readonly lift: LiftTracker | null
  private readonly floor: FloorTracker | null
  /** When a joint that is being measured last jumped about. */
  private shakyAt = -Infinity
  /** Frames in a row at or past the line the current phase is waiting for. */
  private dwell = 0

  constructor(private readonly def: ExerciseDefinition, thresholds?: Partial<Thresholds>) {
    this.th = { ...def.defaultThresholds, ...thresholds }
    this.sides = new SideSelector((side) => def.requiredJoints(side))
    this.lift = def.lift ? new LiftTracker(def.lift) : null
    this.floor = def.floor ? new FloorTracker(def.floor.flatDeg) : null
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
    this.shakyAt = -Infinity
    this.turn = null
    this.lift?.reset()
    this.floor?.reset()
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
    this.lift?.reset()
    this.floor?.reset()
    this.lostSince = null
    this.gateFailSince = null
    return events[0] ?? null
  }

  update(input: PoseFrame): CounterSnapshot {
    const events: RepEvent[] = []
    const t = input.t

    // Everything below reads the steadied pose, never the raw one (see PoseStabilizer).
    const st = this.stabilizer.update(input)
    const frame = st.frame
    const side0 = this.sides.side
    const relocated = side0 !== null && this.def.requiredJoints(side0).some((j) => st.relocated.includes(j))
    const shaky = side0 !== null && this.def.requiredJoints(side0).some((j) => st.shaky.includes(j))
    if (shaky) this.shakyAt = t
    const provenBottom = this.phase === 'bottom' || this.phase === 'ascending'
    if (relocated && !st.reacquired && provenBottom && this.attempt && this.lift) {
      // Down there the pose can collapse for a few frames and come back. The bottom was already held, so keep the rep,
      // but the way up has to be seen again from here, on a pose that has settled. Only where height backs up the joint.
      this.attempt.doubtSince = t
    } else if ((st.reacquired || relocated) && MID_REP.has(this.phase)) {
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

    this.trackTurn(turnRatio(frame, side), t)
    const gates = this.def.gates(frame, side, this.th)
    const failing = gates.find((g) => !g.pass)
    const calm = t - this.shakyAt > CALM_MS
    const seen = this.lift ? this.withLift(this.lift, frame, side, failing === undefined && calm) : this.def.primary(frame, side)
    const raw = this.floor && this.def.floor
      ? this.floor.update(seen, t, this.def.floor.turned(frame, side), (this.phase === 'waiting' || this.phase === 'top') && failing === undefined, this.th.top, this.th.bottom, calm, this.phase === 'waiting')
      : seen
    const s = this.filter.filter(raw, t)
    const vis = meanVisibility(frame, required)

    let gatesOk = true
    if (failing && MID_REP.has(this.phase) && gates.every((g) => g.pass || g.guess)) {
      // Hidden joints can't end a rep. They still can't finish one either: see `failingNow` in step().
      this.gateFailSince = null
    } else if (failing) {
      this.gateFailSince ??= t
      gatesOk = t - this.gateFailSince < this.th.toleranceMs
    } else {
      this.gateFailSince = null
    }

    if (this.attempt) {
      this.attempt.min = Math.min(this.attempt.min, s)
      this.attempt.max = Math.max(this.attempt.max, s)
      this.attempt.visSum += vis
      this.attempt.visN += 1
      if (this.def.bothArms) this.watchFarArm(this.attempt, frame, side)
    }

    const doubt = this.attempt?.doubtSince ?? null
    if (this.attempt && doubt !== null && t - doubt < DOUBT_MS) {
      // Wait at the bottom.
      this.phase = 'bottom'
      this.dwell = 0
      this.ascendMax = -Infinity
      this.attempt.sawWayUp = false
    } else if (!gatesOk && failing) {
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

  /**
   * The joint as seen flat and in 3D, combined with how low the body is. From the front a bent knee can look almost
   * straight in the flat picture, and from a low camera straight arms look bent; 3D and height don't share those errors.
   */
  private withLift(lift: LiftTracker, frame: PoseFrame, side: Side, inPosition: boolean): number {
    const flat = this.def.primary(frame, side)
    const [a, b, c] = this.def.primaryJoints(side).map((i) => frame.world?.[i])
    const deep = a && b && c ? angle3Deg(a, b, c) : flat
    return lift.update(frame, side, flat, deep, inPosition)
  }

  private watchFarArm(a: Attempt, frame: PoseFrame, side: Side): void {
    const joints = this.def.primaryJoints(side === 'left' ? 'right' : 'left')
    if (joints.some((j) => (frame.landmarks?.[j]?.visibility ?? 0) < FAR_VISIBILITY)) return
    const [p, q, r] = joints.map((j) => frame.world?.[j])
    const deep = p && q && r ? angle3Deg(p, q, r) : 180
    a.far.min = Math.min(a.far.min, deep, this.def.primary(frame, side === 'left' ? 'right' : 'left'))
    a.far.frames += 1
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
    const top = th.top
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
          this.attempt = { start: this.lastTopT, min: s, max: top, visSum: vis, visN: 1, sawWayUp: false, doubtSince: null, far: { min: Infinity, frames: 0 } }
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
        // While a joint jumps about, a high point isn't one: only a dip from a settled pose is giving up on the lockout.
        this.ascendMax = t - this.shakyAt > CALM_MS ? Math.max(this.ascendMax, s) : s
        if (s >= top && failingNow) {
          // Hold here: either the gate recovers (and the rep completes) or it fails for good.
          this.dwell = 0
        } else if (this.held(s >= top)) {
          const m = this.attemptMetrics(t, side)
          if (!this.attempt?.sawWayUp) {
            this.emit(events, 'voided', 'tracking_lost', t, m)
          } else if (m.durationMs < th.minRepMs) {
            this.emit(events, 'rejected', 'too_fast', t, m)
          } else if (this.attempt.far.frames >= FAR_FRAMES && this.attempt.far.min > th.bottom + FAR_SLACK_DEG) {
            this.emit(events, 'rejected', 'not_in_position', t, m)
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
    if (s >= this.th.top) {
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
    return { t, phase: this.phase, side: this.sides.side, turned: this.turned, tracking, missingJoints, signals, gates, count: this.count, events, pose, top: this.th.top }
  }
}
