import { describe, expect, it } from 'vitest'
import { PoseStabilizer, RepCounter, pushUp } from '@readyup/exercise'
import { generate, presetById, presetFrames } from '@readyup/sim'
import type { PoseFrame } from '@readyup/pose-types'
import { nonCounts, runFrames, runPreset } from './helpers'

// cv, 2026-12-21: "care more for counting double reps. have systems to prevent." These tests feed the
// counter the ways real pose models go wrong and check one rep is always one count.

/** Copies a frame with the near (left) wrist moved so the elbow reads dead straight: a one-frame fake top. */
function straightArmSpike(f: PoseFrame): PoseFrame {
  const l = f.landmarks!.map((p) => ({ ...p }))
  const s = l[11]!
  const e = l[13]!
  const w = l[15]!
  const fore = Math.hypot(w.x - e.x, w.y - e.y)
  const ux = e.x - s.x
  const uy = e.y - s.y
  const n = Math.hypot(ux, uy) || 1
  l[15] = { ...w, x: e.x + (ux / n) * fore, y: e.y + (uy / n) * fore }
  return { ...f, landmarks: l }
}

describe('double counts', () => {
  it('a one-frame straight-arm glitch at the bottom of every rep never adds a count', () => {
    const frames = presetFrames('full_normal')
    const c = new RepCounter(pushUp)
    let bottoms = 0
    let count = 0
    for (const f of frames) {
      const snap = c.update(f)
      count = snap.count
      if (snap.phase === 'bottom' && f.landmarks) {
        // Right after the bottom is reached, the model throws one frame with the arm straight.
        count = c.update(straightArmSpike({ ...f, t: f.t + 1 })).count
        bottoms++
      }
    }
    expect(bottoms).toBeGreaterThan(10)
    expect(count).toBe(10)
  })

  it('two glitch frames in a row at the bottom still never add a count', () => {
    const frames = presetFrames('full_normal')
    const out: PoseFrame[] = []
    let prevPhase = ''
    const probe = new RepCounter(pushUp)
    for (const f of frames) {
      const snap = probe.update(f)
      out.push(f)
      if (snap.phase === 'bottom' && prevPhase !== 'bottom' && f.landmarks) {
        out.push(straightArmSpike({ ...f, t: f.t + 1 }), straightArmSpike({ ...f, t: f.t + 2 }))
      }
      prevPhase = snap.phase
    }
    expect(runFrames(out).count).toBe(10)
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('joints jumping across the picture on 8 in 100 frames (seed %i): exactly 10', (seed) => {
    const r = runPreset('glitchy', { seed })
    expect(r.count).toBe(10)
    expect(r.events.filter((e) => e.outcome === 'counted')).toHaveLength(10)
  })

  it.each([1, 2, 3])('glitches never turn half reps into counts (seed %i)', (seed) => {
    const p = presetById('half_reps')!
    expect(runFrames(generate(p.segments, { seed, glitchRate: 0.08 })).count).toBe(0)
  })

  it('reps faster than a body can do them are refused, with a reason', () => {
    const r = runPreset('full_normal', {}, { minRepMs: 5000 })
    expect(r.count).toBe(0)
    expect(r.byReason['rejected:too_fast']).toBe(10)
  })

  it('a whole-body jump (the model locks on to something else) voids the rep in progress', () => {
    const frames = presetFrames('full_normal')
    const c = new RepCounter(pushUp)
    let voided = 0
    let jumped = false
    for (const f of frames) {
      if (c.update(f).phase === 'descending' && f.landmarks) {
        jumped = true
        // From here on, the "person" is 35% of the picture to the right: a different lock-on.
        const shift = (fr: PoseFrame): PoseFrame => ({ ...fr, landmarks: fr.landmarks ? fr.landmarks.map((p) => ({ ...p, x: p.x + 0.35 })) : null })
        for (const g of frames.filter((g) => g.t > f.t)) voided += c.update(shift(g)).events.filter((e) => e.outcome === 'voided').length
        break
      }
    }
    expect(jumped).toBe(true)
    expect(voided).toBe(1)
  })
})

describe('your own lockout (low cameras)', () => {
  it('push-ups filmed from the floor, where straight arms read about 142°, all count', () => {
    const r = runPreset('floor_camera')
    expect(r.count).toBe(10)
    expect(nonCounts(r)).toEqual([])
  })

  it('the old fixed 150° top would have counted none of them', () => {
    expect(runPreset('floor_camera', {}, { topFloor: 150 }).count).toBe(0)
  })

  it('never learns a top below 135°: bent-arm "push-ups" from a 125° plank never count', () => {
    const p = presetById('floor_camera')!
    const frames = generate([
      { kind: 'hold', pose: 'plank', deg: 125, durationMs: 1500 },
      { kind: 'reps', pose: 'plank', reps: 10, topDeg: 125, bottomDeg: 70, descendMs: 700, ascendMs: 700, holdTopMs: 500, holdBottomMs: 100 }
    ], p.options)
    expect(runFrames(frames).count).toBe(0)
  })

  it('half reps that never straighten the arms stay refused even after a straight plank', () => {
    expect(runPreset('no_lockout').count).toBe(0)
  })

  it('the top it uses is exposed on every snapshot, and never above the set threshold', () => {
    const c = new RepCounter(pushUp)
    const tops = presetFrames('floor_camera').map((f) => c.update(f).top)
    expect(tops[0]).toBe(150)
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(135)
    expect(tops[tops.length - 1]).toBeLessThan(142)
    expect(Math.max(...tops)).toBeLessThanOrEqual(150)
  })
})

describe('pose stabilizer', () => {
  const frames = presetFrames('full_normal')

  it('holds a joint that jumps impossibly far for one frame, then lets it go', () => {
    const s = new PoseStabilizer()
    s.update(frames[0]!)
    s.update(frames[1]!)
    const glitch = { ...frames[2]!, landmarks: frames[2]!.landmarks!.map((p, i) => (i === 15 ? { ...p, x: 0.95, y: 0.05 } : p)) }
    const out = s.update(glitch)
    expect(out.held).toBe(1)
    expect(Math.abs(out.frame.landmarks![15]!.x - frames[1]!.landmarks![15]!.x)).toBeLessThan(0.01)
    const next = s.update(frames[3]!)
    expect(next.held).toBe(0)
    expect(Math.abs(next.frame.landmarks![15]!.x - frames[3]!.landmarks![15]!.x)).toBeLessThan(0.01)
  })

  it('passes "nobody here" straight through, and says when someone is found again after a gap', () => {
    const s = new PoseStabilizer()
    s.update(frames[0]!)
    expect(s.update({ ...frames[1]!, landmarks: null }).frame.landmarks).toBeNull()
    const back = s.update({ ...frames[30]!, t: frames[0]!.t + 2000 })
    expect(back.reacquired).toBe(true)
  })

  it('does not change a clean pose when it does not smooth', () => {
    const s = new PoseStabilizer()
    for (const f of frames.slice(0, 60)) {
      const out = s.update(f).frame.landmarks!
      expect(out[13]!.x).toBeCloseTo(f.landmarks![13]!.x, 6)
    }
  })
})

describe('slow cameras', () => {
  // 15 fps is where one rep used to become two: a joint placed wrong at the wrong moment was held long enough to fake a bottom.
  it.each([20, 15, 12])('glitchy tracking at %i fps never adds a rep', (fps) => {
    const segs = presetById('full_normal')!.segments
    let missed = 0
    for (let seed = 1; seed <= 60; seed++) {
      for (const glitchRate of [0.03, 0.08]) {
        const n = runFrames(generate(segs, { fps, seed: seed * 97, glitchRate, noisePx: 2 })).count
        expect(n).toBeLessThanOrEqual(10)
        missed += 10 - n
      }
    }
    // Being strict costs almost nothing: under 3 in 100 real reps.
    expect(missed / 1200).toBeLessThan(0.03)
  })

  it('a joint that settles somewhere impossible is reported, and a repeated frame is ignored', () => {
    const frames = presetFrames('full_normal')
    const s = new PoseStabilizer()
    for (const f of frames.slice(0, 5)) s.update(f)
    const moved = (f: PoseFrame): PoseFrame => ({ ...f, landmarks: f.landmarks!.map((l, i) => (i === 15 ? { ...l, x: 0.95, y: 0.05 } : l)) })
    const out = frames.slice(5, 9).map((f) => s.update(moved(f)))
    expect(out.map((o) => o.relocated)).toEqual([[], [], [], [15]])
    const again = s.update({ ...frames[8]!, landmarks: frames[0]!.landmarks })
    expect(again.frame.landmarks![15]!.x).toBeCloseTo(0.95)
  })
})
