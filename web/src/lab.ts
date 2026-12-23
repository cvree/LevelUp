import { RepCounter, exerciseById, type CounterSnapshot, type RepEvent, type Thresholds } from '@readyup/exercise'
import type { PoseFrame } from '@readyup/pose-types'
import { generate, presetFrames } from '@readyup/sim'

/**
 * The website's Rep Lab, minus the page: simulated movement runs through the app's own RepCounter, next to the
 * counter most tutorials build. Everything the page claims about the two is asserted in web/test/lab.test.ts.
 */
export interface Scenario {
  id: string
  /** Preset in packages/sim. */
  preset: string
  exerciseId: string
  title: string
  blurb: string
  /** Reps a fair judge would give. */
  fair: number
  /** What the simple counter says. The home page shows it before you press anything. */
  simple: number
  /** Said when the scenario ends. */
  lesson: string
}

export const SCENARIOS: readonly Scenario[] = [
  { id: 'clean', preset: 'full_normal', exerciseId: 'push_up', title: 'Clean push-ups', blurb: 'Ten good ones.', fair: 10, simple: 10,
    lesson: 'Ten good reps, ten counted. Both get this one right.' },
  { id: 'half', preset: 'half_reps', exerciseId: 'push_up', title: 'Half reps', blurb: 'Only halfway down.', fair: 0, simple: 0,
    lesson: 'Nothing counted, and each one got a reason you can act on.' },
  { id: 'hips', preset: 'hips_sagging', exerciseId: 'push_up', title: 'Sagging hips', blurb: 'Arms work, body doesn\'t.', fair: 0, simple: 10,
    lesson: 'The elbows did everything right. LevelUp also checks the line from shoulder to ankle.' },
  { id: 'curls', preset: 'arm_curls', exerciseId: 'push_up', title: 'Arm curls', blurb: 'Standing up, faking it.', fair: 0, simple: 5,
    lesson: 'Same elbow angles as a push-up, but you\'re standing. No reps for that.' },
  { id: 'glitch', preset: 'glitchy', exerciseId: 'push_up', title: 'Glitchy tracking', blurb: 'Joints jump around.', fair: 10, simple: 13,
    lesson: 'In 8% of frames a joint teleports. LevelUp throws those out, so one rep never counts twice.' },
  { id: 'knees', preset: 'knee_push_ups', exerciseId: 'push_up', title: 'Knees down', blurb: 'Set to full push-ups, done on the knees.', fair: 0, simple: 10,
    lesson: 'Great exercise, different exercise. LevelUp sees the bent knees and offers to switch.' }
]

/**
 * The usual tutorial counter: under the bottom angle, then over the top angle, is a rep. Same angles as LevelUp,
 * raw frames, no position checks.
 */
export class SimpleCounter {
  count = 0
  private down = false
  update(angle: number, th: Pick<Thresholds, 'top' | 'bottom'>): number {
    if (angle <= th.bottom) this.down = true
    else if (angle >= th.top && this.down) {
      this.down = false
      this.count++
    }
    return this.count
  }
}

export interface LabStep {
  frame: PoseFrame
  snap: CounterSnapshot
  simple: number
  thresholds: Thresholds
  events: RepEvent[]
}

/** One run: feed it frames, read both counts. */
export class LabRun {
  readonly counter: RepCounter
  readonly simple = new SimpleCounter()

  constructor(readonly exerciseId: string) {
    this.counter = new RepCounter(exerciseById(exerciseId))
  }

  step(frame: PoseFrame): LabStep {
    const snap = this.counter.update(frame)
    const thresholds = this.counter.thresholds
    if (frame.landmarks) this.simple.update(this.counter.exercise.primary(frame, snap.side ?? 'left'), thresholds)
    return { frame, snap, simple: this.simple.count, thresholds, events: snap.events }
  }
}

export const framesFor = (s: Scenario): PoseFrame[] => presetFrames(s.preset)

export const DRIVE_TOP = 172
export const DRIVE_BOTTOM = 62
const DRIVE_DEG_PER_S = 420

/** "You drive": the elbow follows your pointer, no faster than an arm can move. */
export class Driver {
  /** 0 = arms straight, 1 = chest at the floor. */
  target = 0
  deg = DRIVE_TOP
  private n = 0

  frame(t: number, dtMs: number): PoseFrame {
    const want = DRIVE_TOP + (DRIVE_BOTTOM - DRIVE_TOP) * Math.min(1, Math.max(0, this.target))
    const max = (DRIVE_DEG_PER_S * Math.min(dtMs, 100)) / 1000
    this.deg += Math.max(-max, Math.min(max, want - this.deg))
    const [f] = generate([{ kind: 'hold', pose: 'plank', deg: this.deg, durationMs: 1 }], { seed: ++this.n })
    return { ...f!, t }
  }
}

/** Plays scenario frames from a clock, whatever the screen's refresh rate. Faster playback still counts every frame. */
export class Player {
  private i = 0
  constructor(private readonly frames: readonly PoseFrame[], private readonly startedAt: number, private readonly speed = 1) {}
  /** The frames due by `now`, restamped to the page's clock. */
  due(now: number): PoseFrame[] {
    const out: PoseFrame[] = []
    for (let f = this.frames[this.i]; f && f.t <= (now - this.startedAt) * this.speed; f = this.frames[++this.i]) out.push({ ...f, t: this.startedAt + f.t })
    return out
  }
  get done(): boolean {
    return this.i >= this.frames.length
  }
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Where the body is over a run (0–1 of the frame), ignoring the few joints a glitch throws across the picture. */
export function bodyBox(frames: readonly PoseFrame[]): Box {
  const pts = frames.flatMap((f) => f.landmarks ?? []).filter((l) => l.visibility >= 0.5)
  const at = (axis: 'x' | 'y', share: number): number => {
    const v = pts.map((p) => p[axis]).sort((a, b) => a - b)
    return v[Math.floor(share * (v.length - 1))] ?? share
  }
  return { x0: at('x', 0.01), y0: at('y', 0.01), x1: at('x', 0.99), y1: at('y', 0.99) }
}

/** The part of the Rep Lab's stage left free by the count and the message line. */
const STAGE_AREA: Box = { x0: 0.15, y0: 0.33, x1: 0.93, y1: 0.8 }

/** The rectangle to draw the whole frame in so that `b` fills the `inside` part of a w×h stage. */
export function zoomTo(b: Box, w: number, h: number, frameAspect: number, inside: Box = STAGE_AREA): { x: number; y: number; w: number; h: number } {
  const area = { x: w * inside.x0, y: h * inside.y0, w: w * (inside.x1 - inside.x0), h: h * (inside.y1 - inside.y0) }
  const bw = Math.max(0.05, b.x1 - b.x0) * frameAspect
  const bh = Math.max(0.05, b.y1 - b.y0)
  const fh = Math.min(area.w / bw, area.h / bh)
  const fw = fh * frameAspect
  return { x: area.x + area.w / 2 - ((b.x0 + b.x1) / 2) * fw, y: area.y + area.h - b.y1 * fh, w: fw, h: fh }
}
