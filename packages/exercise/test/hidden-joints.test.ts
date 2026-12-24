import { describe, expect, it } from 'vitest'
import { RepCounter, exerciseById, type RepEvent } from '@readyup/exercise'
import { generate, type Segment } from '@readyup/sim'
import { LM, type PoseFrame } from '@readyup/pose-types'

const LEAD = 1500
const REP = 2000
/** Straight arms, then one push-up every 2 s: 800 ms down, 200 ms at the bottom, 800 ms up, 200 ms at the top. */
const set = (reps: number, bottomDeg = 80): Segment[] => [
  { kind: 'hold', pose: 'plank', deg: 172, durationMs: LEAD },
  { kind: 'reps', pose: 'plank', reps, topDeg: 172, bottomDeg, descendMs: 800, ascendMs: 800, holdTopMs: 200, holdBottomMs: 200 },
  { kind: 'hold', pose: 'plank', deg: 172, durationMs: 600 }
]

function run(segments: Segment[], edit: (f: PoseFrame, inRep: number) => void, turnDeg = 0): { count: number; events: RepEvent[] } {
  const c = new RepCounter(exerciseById('push_up'))
  const events: RepEvent[] = []
  let count = 0
  for (const f of generate(segments, { turnDeg })) {
    const frame: PoseFrame = { ...f, landmarks: f.landmarks?.map((l) => ({ ...l })) ?? null, world: f.world?.map((l) => ({ ...l })) ?? null }
    edit(frame, f.t < LEAD ? -1 : (f.t - LEAD) % REP)
    const s = c.update(frame)
    events.push(...s.events)
    count = s.count
  }
  return { count, events }
}

/** Throws both arms far across the picture. */
function collapse(f: PoseFrame): void {
  for (const i of [LM.LEFT_ELBOW, LM.RIGHT_ELBOW, LM.LEFT_WRIST, LM.RIGHT_WRIST]) f.landmarks![i]!.x += 0.45
}

/** Facing the camera the legs hide behind you, and at the bottom the model folds them up. */
const foldedLegs = (visibility: number) => (f: PoseFrame, inRep: number): void => {
  for (const i of [LM.LEFT_KNEE, LM.RIGHT_KNEE, LM.LEFT_ANKLE, LM.RIGHT_ANKLE]) f.landmarks![i]!.visibility = visibility
  if (inRep < 600 || inRep > 1500) return
  for (const i of [LM.LEFT_HIP, LM.RIGHT_HIP]) f.world![i]!.y -= 0.25
}

describe('a pose that breaks down at the bottom of a push-up', () => {
  it('keeps the rep, and counts it once', () => {
    const r = run(set(5), (f, inRep) => { if (inRep > 1030 && inRep < 1230) collapse(f) })
    expect(r.count).toBe(5)
  })
  it('never makes a rep out of a half one', () => {
    expect(run(set(5, 125), (f, inRep) => { if (inRep > 1030 && inRep < 1230) collapse(f) }).count).toBe(0)
  })
  it('still voids when it breaks down on the way to the bottom', () => {
    const r = run(set(1), (f, inRep) => { if (inRep > 500 && inRep < 700) collapse(f) })
    expect(r.count).toBe(0)
  })
})

describe('legs hidden behind the body', () => {
  it('a bad guess at the hips does not end the rep', () => {
    const r = run(set(5), foldedLegs(0.1), 80)
    expect(r.count).toBe(5)
    expect(r.events.every((e) => e.outcome === 'counted')).toBe(true)
  })
  it('hips that are really seen to pike still do', () => {
    expect(run(set(5), foldedLegs(0.95), 80).count).toBe(0)
  })
  it('half reps still never count', () => expect(run(set(5, 125), foldedLegs(0.1), 80).count).toBe(0))
})

describe('a plank with one hand lifting to the other shoulder', () => {
  it('is not a push-up, facing the camera', () => {
    const taps = run([{ kind: 'hold', pose: 'plank', deg: 172, durationMs: 14_000 }], (f, inRep) => {
      if (inRep < 500 || inRep > 1300) return
      for (const pose of [f.landmarks!, f.world!]) {
        const [s, e, w] = [pose[LM.LEFT_SHOULDER]!, pose[LM.LEFT_ELBOW]!, pose[LM.LEFT_WRIST]!]
        const lift = Math.min(1, (inRep - 500) / 200, (1300 - inRep) / 200)
        w.y += (s.y + (e.y - s.y) * 0.3 - w.y) * lift
      }
      f.landmarks![LM.LEFT_WRIST]!.visibility = 1
      f.landmarks![LM.RIGHT_WRIST]!.visibility = 1
      f.landmarks![LM.RIGHT_SHOULDER]!.visibility = 1
    }, 80)
    expect(taps.count).toBe(0)
  })
})
