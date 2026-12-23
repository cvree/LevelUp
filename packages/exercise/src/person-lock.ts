import type { PoseFrame, Side } from '@readyup/pose-types'
import { meanVisibility } from './side'
import { torsoPx } from './stabilize'
import type { ExerciseDefinition, Thresholds } from './types'

/** A part of the picture, 0–1 from the top left. */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** What the pose model may see of the next frame. The rest is painted over before it looks. */
export interface PoseView {
  mode: 'only' | 'except'
  box: Box
}

/** In position this long before you are the one to follow (ms). */
const LOCK_AFTER_MS = 300
/** Someone found but not in position for this long: look whether somebody else is (ms). */
const LOOK_AFTER_MS = 700
/** A look around lasts at most this many frames; two good ones settle it. */
const LOOK_FRAMES = 6
const LOOK_NEEDS = 2
/** Time until the next look when the last one found nobody better, doubling up to the maximum (ms). */
const LOOK_AGAIN_MS = 1500
const LOOK_AGAIN_MAX_MS = 12_000
/** Frames to find the first person again after a look, before the whole picture is shown. */
const RETURN_FRAMES = 5
/** The part of the picture kept is where you were over this long, so it covers a whole rep (ms). */
const KEEP_MS = 4000
/** Room around you, as a share of your size. */
const KEEP_MARGIN = 0.3
const HIDE_MARGIN = 0.08
/** Nobody in the kept part for this long: you left, so look at the whole picture again (ms). */
const RELEASE_LOST_MS = 1200
/** You are there but out of position for this long: the set is over or somebody else walked in (ms). */
const RELEASE_OUT_MS = 5000
/** How much bigger (closer to the camera) somebody must be when both are in position. */
const CLEARLY_BIGGER = 1.5
/** Someone who only stands there and hasn't started a rep in this long may be the wrong person (ms). */
const IDLE_MS = 6000

type Mode =
  | { kind: 'open' }
  | { kind: 'look'; frames: number; found: PoseFrame[]; ok: number; from: PoseFrame; yields: boolean }
  | { kind: 'return'; frames: number; to: PoseFrame }
  | { kind: 'locked'; since: number; moved: boolean }

function boxOf(frame: PoseFrame): Box {
  const lms = frame.landmarks!
  const xs = lms.map((l) => l.x)
  const ys = lms.map((l) => l.y)
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

function union(boxes: readonly Box[]): Box {
  return {
    x0: Math.min(...boxes.map((b) => b.x0)),
    y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)),
    y1: Math.max(...boxes.map((b) => b.y1))
  }
}

/**
 * Follows the person who is exercising, not whoever the model happens to see.
 *
 * The model follows one person and can't be told which. With a friend on the couch behind you it often picks the friend,
 * and your reps don't count. So before a set is under way this checks who is in position for the exercise: it hides the
 * person being followed for a few frames and sees who else is there. Once you are in position, everything outside the
 * space you move in is hidden from the model, so nobody else can take over until you leave.
 *
 * It never looks around in the middle of a rep, and frames spent looking are not counted or drawn.
 */
export class PersonLock {
  private mode: Mode = { kind: 'open' }
  private recent: Array<{ t: number; box: Box }> = []
  private inSince: number | null = null
  private outSince: number | null = null
  private lostSince: number | null = null
  private nextLook = 0
  private lookGap = LOOK_AGAIN_MS
  private looked = false

  constructor(private readonly def: ExerciseDefinition, private readonly th: Thresholds = def.defaultThresholds) {}

  get locked(): boolean {
    return this.mode.kind === 'locked'
  }

  reset(): void {
    this.mode = { kind: 'open' }
    this.recent = []
    this.inSince = this.outSince = this.lostSince = null
    this.nextLook = 0
    this.lookGap = LOOK_AGAIN_MS
    this.looked = false
  }

  /** What the model may see of the next frame, or null for all of it. */
  get view(): PoseView | null {
    const m = this.mode
    if (m.kind === 'look') return { mode: 'except', box: grow(boxOf(m.from), HIDE_MARGIN) }
    if (m.kind === 'return') return { mode: 'only', box: grow(boxOf(m.to), KEEP_MARGIN) }
    if (m.kind === 'locked' && this.recent.length > 0) return { mode: 'only', box: grow(union(this.recent.map((r) => r.box)), KEEP_MARGIN) }
    return null
  }

  /**
   * Takes the pose found in a frame that was shown through `view`.
   * @param midRep a rep is in progress, so don't look around now
   * @returns whether this frame is about the person being followed. If not, neither count nor draw it.
   */
  update(frame: PoseFrame, midRep: boolean): boolean {
    const box = frame.landmarks ? boxOf(frame) : null
    const ok = box !== null && this.inPosition(frame)
    const t = frame.t
    const m = this.mode

    if (m.kind === 'look') {
      m.frames += 1
      if (box) {
        m.found.push(frame)
        if (ok) m.ok += 1
      }
      const last = m.found[m.found.length - 1]
      const better = last !== undefined && m.ok >= LOOK_NEEDS && (m.yields || size(last) > size(m.from) * CLEARLY_BIGGER)
      if (better) {
        this.lock(t, [{ t, box: boxOf(last) }])
        return true
      }
      if (m.frames >= LOOK_FRAMES || (m.frames >= LOOK_NEEDS && m.found.length === 0) || m.found.length >= LOOK_FRAMES - 1) {
        this.looked = true
        this.nextLook = t + this.lookGap
        this.lookGap = Math.min(LOOK_AGAIN_MAX_MS, this.lookGap * 2)
        this.mode = { kind: 'return', frames: 0, to: m.from }
      }
      return false
    }

    if (m.kind === 'return') {
      m.frames += 1
      if (!box && m.frames < RETURN_FRAMES) return false
      this.mode = { kind: 'open' }
    }

    if (!box) {
      this.lostSince ??= t
      this.inSince = null
      if (t - this.lostSince >= RELEASE_LOST_MS) this.release()
      return true
    }
    this.lostSince = null
    this.recent.push({ t, box })
    while (this.recent.length > 1 && t - this.recent[0]!.t > KEEP_MS) this.recent.shift()
    if (ok) {
      this.inSince ??= t
      this.outSince = null
    } else {
      this.inSince = null
      this.outSince ??= t
    }

    if (this.mode.kind === 'locked') {
      if (midRep) this.mode.moved = true
      if (this.outSince !== null && t - this.outSince >= RELEASE_OUT_MS) this.release()
      // Locked on to someone who just stands there: check whether the person exercising is somebody else.
      else if (this.def.commonPose && !this.mode.moved && t - this.mode.since >= IDLE_MS && t >= this.nextLook) this.look(frame, true)
      return true
    }
    if (midRep) return true
    const steady = this.inSince !== null && t - this.inSince >= LOCK_AFTER_MS
    // In position, and already sure nobody closer to the camera is too: this is the one. When everybody standing around
    // is in position, a look proves nothing, so follow this one and check again only if they never start a rep.
    if (steady && (this.looked || this.def.commonPose)) this.lock(t, this.recent.filter((r) => r.t >= this.inSince!))
    else if (steady || (this.outSince !== null && t - this.outSince >= LOOK_AFTER_MS && t >= this.nextLook && !this.def.commonPose)) {
      this.look(frame, !ok)
    }
    return true
  }

  /** @param yields anybody in position is better than the person being followed, whatever their size */
  private look(from: PoseFrame, yields: boolean): void {
    this.mode = { kind: 'look', frames: 0, found: [], ok: 0, from, yields }
  }

  private lock(t: number, recent: Array<{ t: number; box: Box }>): void {
    this.mode = { kind: 'locked', since: t, moved: false }
    this.recent = recent
    this.inSince = this.outSince = this.lostSince = null
  }

  private release(): void {
    this.mode = { kind: 'open' }
    this.recent = []
    this.inSince = this.outSince = null
    this.looked = false
  }

  /** In position for the exercise, seen from either side. */
  private inPosition(frame: PoseFrame): boolean {
    const sides: Side[] = ['left', 'right']
    return sides.some(
      (s) => meanVisibility(frame, this.def.requiredJoints(s)) >= this.th.minVisibility && this.def.gates(frame, s, this.th).every((g) => g.pass)
    )
  }
}

function grow(b: Box, share: number): Box {
  const k = Math.max(b.x1 - b.x0, b.y1 - b.y0) * share
  return { x0: Math.max(0, b.x0 - k), y0: Math.max(0, b.y0 - k), x1: Math.min(1, b.x1 + k), y1: Math.min(1, b.y1 + k) }
}

/** How big somebody is in the picture, whether they stand, crouch or lie down. */
function size(f: PoseFrame): number {
  return torsoPx(f.landmarks!, f.width, f.height)
}
