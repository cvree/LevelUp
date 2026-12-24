import { RepCounter, exerciseById, type RepEvent } from '@readyup/exercise'
import { LOSS_MODE_BACKSTOP, type CoachRules } from '@readyup/session'
import { generate, normalReps, type PoseKind, type Segment } from '@readyup/sim'
import type { FrameView } from '../../engine/engine'

/**
 * The first-run demos: what happens in each and when (pure, no canvas). They are drawn live rather than shipped as video
 * files, so they stay sharp at any size, always match the current look, and change with what you pick: your exercise,
 * your game, your timer. Every one runs 2 to 8 seconds (cv, 2026-12-24: "extremely short ... 2-8 seconds max each").
 */
export type ClipId = 'loop' | 'move' | 'game' | 'when' | 'hidden' | 'camera'

export interface Beat {
  /** Seconds into the clip. The first is always 0. */
  at: number
  /** Three to six words: the instruction under the picture. */
  label: string
}
export interface Clip {
  seconds: number
  beats: readonly Beat[]
}

export type WhenRule = Pick<CoachRules, 'everyGames'> & { ringOn: 'games' | 'loss' | 'time'; playMinutes: number }

/** What the demos show depends on what's picked so far. */
export interface DemoChoices {
  exerciseId: string
  /** The game's name, or null before one is picked. */
  game: string | null
  when: WhenRule
}

export const MIN_CLIP_SECONDS = 2
export const MAX_CLIP_SECONDS = 8

export function clipFor(id: ClipId, c: DemoChoices): Clip {
  switch (id) {
    case 'loop':
      return { seconds: 7, beats: [{ at: 0, label: 'Your match ends' }, { at: 1.8, label: 'You do a quick set' }, { at: 4.8, label: 'Your fighter grows' }] }
    case 'move': {
      const [go, back] = c.exerciseId === 'sit_up' ? ['up', 'down'] : ['down', 'up']
      return { seconds: MOVE_MS / 1000, beats: [{ at: 0, label: `All the way ${go}` }, { at: 1.75, label: `Back ${back}: it counts` }, { at: 3.95, label: "Halfway doesn't count" }] }
    }
    case 'game':
      return { seconds: 6, beats: [{ at: 0, label: 'No game, no alarm' }, { at: 1.8, label: `You open ${c.game ?? 'your game'}` }, { at: 3.8, label: 'LevelUp starts watching' }] }
    case 'when':
      return c.when.ringOn === 'time'
        ? { seconds: 6, beats: [{ at: 0, label: `${c.when.playMinutes} minutes of play` }, { at: 2.4, label: 'Your match finishes first' }, { at: 4.2, label: 'Then the set' }] }
        : { seconds: 6, beats: [{ at: 0, label: 'You play' }, { at: ringTimes(c.when)[0]!, label: whenLabel(c.when) }] }
    case 'hidden':
      return { seconds: 7, beats: [{ at: 0, label: 'PC starts, nothing pops up' }, { at: 2.2, label: 'It waits by the clock' }, { at: 4.6, label: 'Click it any time' }] }
    case 'camera':
      return { seconds: 6, beats: [{ at: 0, label: 'Camera at your side' }, { at: 2, label: '2 to 3 metres away' }, { at: 4, label: 'Whole body in view' }] }
  }
}

function whenLabel(w: WhenRule): string {
  if (w.ringOn === 'loss') return 'You lose: set time'
  return w.everyGames === 1 ? 'Every match: set time' : w.everyGames === 2 ? 'Every other match: set time' : 'Every third match: set time'
}

/** The beat playing at `t` seconds. */
export function beatAt(clip: Clip, t: number): number {
  let i = 0
  clip.beats.forEach((b, k) => { if (t >= b.at) i = k })
  return i
}

/** The moment that best shows a beat on its own: just before the next one. Reduced motion shows these as stills. */
export function stillOf(clip: Clip, beat: number): number {
  const end = clip.beats[beat + 1]?.at ?? clip.seconds
  const start = clip.beats[beat]?.at ?? 0
  return start + (end - start) * 0.86
}

// ---------------------------------------------------------------- "when": six matches, and which ones ring

/** The demo's match results. Two losses, never three wins in a row, so the loss rule never needs its backstop here. */
export const DEMO_MATCHES = ['win', 'loss', 'win', 'win', 'loss', 'win'] as const
/** Match `i` lands at this second. */
export const matchTime = (i: number): number => 0.5 + i * 0.8

/** Which demo matches a set follows, by the coach's own rules. */
export function ringsAfter(w: WhenRule): boolean[] {
  let since = 0
  return DEMO_MATCHES.map((r) => {
    since++
    const ring = w.ringOn === 'loss' ? r === 'loss' || since >= LOSS_MODE_BACKSTOP : since >= w.everyGames
    if (ring) since = 0
    return ring
  })
}

function ringTimes(w: WhenRule): number[] {
  return ringsAfter(w).flatMap((r, i) => (r ? [matchTime(i)] : []))
}

// ---------------------------------------------------------------- "move": simulated reps judged by the real counter

export const MOVE_MS = 6500

const MOVES: Record<string, { pose: PoseKind; top: number; bottom: number; half: number }> = {
  push_up: { pose: 'plank', top: 170, bottom: 78, half: 122 },
  knee_push_up: { pose: 'knee_plank', top: 170, bottom: 78, half: 122 },
  squat: { pose: 'squat', top: 175, bottom: 76, half: 112 },
  sit_up: { pose: 'situp', top: 0, bottom: 78, half: 35 }
}

export interface MoveFrame {
  view: FrameView
  count: number
  /** The latest verdict on a rep, and when it came (ms). */
  last: { event: RepEvent; at: number } | null
}

/** Two full reps and one that stops halfway, for one exercise, read by the counter the app uses on you. */
export function moveFrames(exerciseId: string): MoveFrame[] {
  const def = exerciseById(exerciseId)
  const m = MOVES[def.id] ?? MOVES.push_up!
  const reps = (n: number, bottomDeg: number): Segment =>
    normalReps({ pose: m.pose, reps: n, topDeg: m.top, bottomDeg, descendMs: 760, ascendMs: 700, holdTopMs: 160, holdBottomMs: 120 })
  const hold = (durationMs: number): Segment => ({ kind: 'hold', pose: m.pose, deg: m.top, durationMs, sag: 0 })
  const counter = new RepCounter(def)
  let last: MoveFrame['last'] = null
  return generate([hold(500), reps(2, m.bottom), reps(1, m.half), hold(780)], { noisePx: 0.2 }).map((frame) => {
    const snap = counter.update(frame)
    const event = snap.events.at(-1)
    if (event) last = { event, at: frame.t }
    return { view: { frame, snap, thresholds: counter.thresholds, source: 'live', exerciseId: def.id }, count: snap.count, last }
  })
}
