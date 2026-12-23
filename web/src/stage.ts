import type { RepEvent } from '@readyup/exercise'
import type { PoseFrame } from '@readyup/pose-types'
import { liveHint } from '../../src/renderer/src/engine/hints'
import type { FrameView } from '../../src/renderer/src/engine/engine'
import { BonesSmoother, drawPose, type Rect, type TracePoint } from '../../src/renderer/src/ui/draw'
import { LabRun, type LabStep } from './lab'

const SAY_MS = 2600

/** A canvas sized to the screen's pixels. */
export function fit(c: HTMLCanvasElement): { w: number; h: number; dpr: number; ctx: CanvasRenderingContext2D } {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const { clientWidth: w, clientHeight: h } = c
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr)
    c.height = Math.round(h * dpr)
  }
  return { w, h, dpr, ctx: c.getContext('2d')! }
}

/** Sets text only when it changed, so nothing re-renders (or re-announces) sixty times a second. */
export function text(el: HTMLElement, value: string | number): void {
  if (el.textContent !== String(value)) el.textContent = String(value)
}

export function restart(el: Element, cls: string): void {
  el.classList.remove(cls)
  void (el as HTMLElement).offsetWidth
  el.classList.add(cls)
}

/** One figure on a canvas, counted by the app's own RepCounter and drawn by the app's own bones. */
export class Stage {
  run: LabRun
  points: TracePoint[] = []
  /** What to tell the person right now: a verdict for a moment after each rep, otherwise the next thing to do. */
  say = ''
  private sayUntil = 0
  private view: FrameView | null = null
  private alpha = 1
  private smoother = new BonesSmoother()

  constructor(readonly canvas: HTMLCanvasElement, exerciseId: string) {
    this.run = new LabRun(exerciseId)
  }

  begin(exerciseId: string): void {
    this.run = new LabRun(exerciseId)
    this.points = []
    this.say = ''
    this.sayUntil = 0
    this.view = null
    this.smoother = new BonesSmoother()
  }

  step(frame: PoseFrame, now: number, camera = false): { step: LabStep; last: RepEvent | undefined } {
    const r = this.run.step(frame)
    const def = this.run.counter.exercise
    const base: FrameView = { frame, snap: r.snap, thresholds: r.thresholds, source: camera ? 'live' : 'sim', exerciseId: def.id }
    const shown = this.smoother.next(base)
    this.alpha = shown.alpha
    this.view = { ...base, frame: { ...frame, landmarks: shown.landmarks } }
    const last = r.events.at(-1)
    this.points.push({ t: frame.t, v: r.snap.signals.primary, ...(last ? { mark: last.outcome } : {}) })
    while (this.points.length && this.points[0]!.t < frame.t - 10_000) this.points.shift()
    if (last) {
      this.say = last.message
      this.sayUntil = now + SAY_MS
    } else if (now > this.sayUntil) this.say = liveHint(r.snap, def, r.thresholds)
    return { step: r, last }
  }

  draw(place: (w: number, h: number, frame: PoseFrame) => Rect, mirror = false): void {
    const b = fit(this.canvas)
    b.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    if (!this.view) return
    b.ctx.globalAlpha = this.alpha
    drawPose(b.ctx, this.view, place(b.w, b.h, this.view.frame), mirror, b.dpr)
    b.ctx.globalAlpha = 1
  }
}
