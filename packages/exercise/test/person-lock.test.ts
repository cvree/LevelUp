import { describe, expect, it } from 'vitest'
import { PersonLock, exerciseById } from '@readyup/exercise'
import { generate, presetById } from '@readyup/sim'
import type { PoseFrame } from '@readyup/pose-types'

const plank = generate([{ kind: 'hold', pose: 'plank', deg: 170, durationMs: 400 }], { seed: 1, noisePx: 0 })[5]!
const standing = generate([{ kind: 'hold', pose: 'squat', deg: 175, durationMs: 400 }], { seed: 1, noisePx: 0 })[5]!

/** The same pose, moved and scaled in the picture. */
const placed = (f: PoseFrame, t: number, dx: number, scale = 1): PoseFrame => ({
  ...f, t, landmarks: f.landmarks!.map((l) => ({ ...l, x: 0.5 + (l.x - 0.5) * scale + dx, y: 0.5 + (l.y - 0.5) * scale }))
})
const nobody = (t: number): PoseFrame => ({ ...plank, t, landmarks: null, world: null })

/** A pretend model: it sees each person whose middle isn't covered, and prefers the first in the list. */
function play(lock: PersonLock, people: (t: number) => PoseFrame[], from: number, ms: number, midRep = false): { seen: PoseFrame[]; skipped: number } {
  const seen: PoseFrame[] = []
  let skipped = 0
  for (let t = from; t < from + ms; t += 33) {
    const v = lock.view
    const f = people(t).find((p) => {
      const xs = p.landmarks!.map((l) => l.x)
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2
      const inside = !v || (mid >= v.box.x0 && mid <= v.box.x1)
      return !v || (v.mode === 'only' ? inside : !inside)
    }) ?? nobody(t)
    if (lock.update(f, midRep)) seen.push(f)
    else skipped++
  }
  return { seen, skipped }
}

describe('PersonLock', () => {
  const pushUps = exerciseById('push_up')
  const couch = (t: number): PoseFrame => placed(standing, t, 0.3, 0.5)
  const you = (t: number): PoseFrame => placed(plank, t, -0.2, 0.5)

  it('leaves the person the model prefers for the one in position, and stays there', () => {
    const lock = new PersonLock(pushUps)
    play(lock, (t) => [couch(t), you(t)], 0, 1500)
    expect(lock.locked).toBe(true)
    const { seen, skipped } = play(lock, (t) => [couch(t), you(t)], 1500, 3000)
    expect(skipped).toBe(0)
    expect(seen.every((f) => f.landmarks![11]!.x < 0.5)).toBe(true)
  })

  it('somebody walking in during a set is hidden from the model', () => {
    const lock = new PersonLock(pushUps)
    play(lock, (t) => [you(t)], 0, 1500)
    expect(lock.locked).toBe(true)
    const { seen } = play(lock, (t) => [couch(t), you(t)], 1500, 3000)
    expect(seen.every((f) => f.landmarks![11]!.x < 0.5)).toBe(true)
  })

  it('alone, it costs a few frames once, then never looks again', () => {
    const lock = new PersonLock(pushUps)
    expect(play(lock, (t) => [you(t)], 0, 1500).skipped).toBeLessThanOrEqual(5)
    expect(play(lock, (t) => [you(t)], 1500, 20_000).skipped).toBe(0)
  })

  it('never looks around in the middle of a rep', () => {
    const lock = new PersonLock(pushUps)
    expect(play(lock, (t) => [couch(t), you(t)], 0, 5000, true).skipped).toBe(0)
    expect(lock.view).toBeNull()
  })

  it('with nobody in position it looks less and less often', () => {
    const lock = new PersonLock(pushUps)
    const first = play(lock, (t) => [couch(t)], 0, 10_000).skipped
    const later = play(lock, (t) => [couch(t)], 30_000, 10_000).skipped
    expect(later).toBeLessThan(first)
    expect(lock.locked).toBe(false)
  })

  it('two people in position: the one clearly closer to the camera', () => {
    const lock = new PersonLock(pushUps)
    const far = (t: number): PoseFrame => placed(plank, t, 0.3, 0.3)
    const near = (t: number): PoseFrame => placed(plank, t, -0.2, 0.6)
    const { seen } = play(lock, (t) => [far(t), near(t)], 0, 2000)
    expect(lock.locked).toBe(true)
    expect(seen.at(-1)!.landmarks![11]!.x).toBeLessThan(0.5)
  })

  it('squats: a bigger person who only stands there gives way to the one who may be squatting', () => {
    const lock = new PersonLock(exerciseById('squat'))
    const big = (t: number): PoseFrame => placed(standing, t, 0.3, 0.9)
    const small = (t: number): PoseFrame => placed(standing, t, -0.2, 0.5)
    expect(play(lock, (t) => [big(t), small(t)], 0, 5000).seen.at(-1)!.landmarks![11]!.x).toBeGreaterThan(0.5)
    expect(play(lock, (t) => [big(t), small(t)], 5000, 3000).seen.at(-1)!.landmarks![11]!.x).toBeLessThan(0.5)
    // Once they move, they keep the lock.
    play(lock, (t) => [big(t), small(t)], 8000, 1000, true)
    expect(play(lock, (t) => [big(t), small(t)], 9000, 20_000).skipped).toBe(0)
  })

  it('lets go when you leave, and shows the whole picture again', () => {
    const lock = new PersonLock(pushUps)
    play(lock, (t) => [you(t)], 0, 1500)
    play(lock, () => [], 1500, 1000)
    expect(lock.locked).toBe(true)
    play(lock, () => [], 2500, 500)
    expect(lock.locked).toBe(false)
    expect(lock.view).toBeNull()
  })

  it('keeps every rep of a real set in view', () => {
    const lock = new PersonLock(pushUps)
    const p = presetById('full_normal')!
    let lost = 0
    for (const f of generate(p.segments, { ...p.options })) {
      const v = lock.view
      if (v?.mode === 'only') lost += f.landmarks!.filter((l) => l.x < v.box.x0 || l.x > v.box.x1 || l.y < v.box.y0 || l.y > v.box.y1).length
      lock.update(f, false)
    }
    expect(lock.locked).toBe(true)
    expect(lost).toBe(0)
  })
})
