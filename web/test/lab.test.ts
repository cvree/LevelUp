import { describe, expect, it } from 'vitest'
import { DRIVE_TOP, Driver, LabRun, Player, SCENARIOS, bodyBox, framesFor, zoomTo } from '../src/lab'

const run = (id: string): { levelup: number; simple: number; reasons: string[] } => {
  const s = SCENARIOS.find((x) => x.id === id)!
  const lab = new LabRun(s.exerciseId)
  const reasons: string[] = []
  let last = { levelup: 0, simple: 0 }
  for (const f of framesFor(s)) {
    const r = lab.step(f)
    last = { levelup: r.snap.count, simple: r.simple }
    reasons.push(...r.events.filter((e) => e.outcome !== 'counted').map((e) => e.reason))
  }
  return { ...last, reasons }
}

// The website shows these numbers next to each other. If the counter changes, the page's story must still be true.
describe('Rep Lab', () => {
  it('LevelUp gives the fair count in every scenario', () => {
    for (const s of SCENARIOS) expect({ id: s.id, n: run(s.id).levelup }).toEqual({ id: s.id, n: s.fair })
  })

  it('the simple counter gets four of the six wrong', () => {
    for (const s of SCENARIOS) expect({ id: s.id, n: run(s.id).simple }).toEqual({ id: s.id, n: s.simple })
    expect(SCENARIOS.filter((s) => s.simple !== s.fair).map((s) => s.id)).toEqual(['hips', 'curls', 'glitch', 'knees'])
  })

  it('every half rep gets a reason', () => {
    expect(run('half').reasons).toEqual(Array(10).fill('not_deep_enough'))
  })

  it('push-ups on the knees are named, not just refused', () => {
    expect(new Set(run('knees').reasons)).toEqual(new Set(['other_exercise']))
  })

  it('you can drive a full rep, and a half one does not count', () => {
    const lab = new LabRun('push_up')
    const d = new Driver()
    let t = 0
    const hold = (target: number, ms: number): number => {
      d.target = target
      let n = 0
      for (const end = t + ms; t < end; t += 33) n = lab.step(d.frame(t, 33)).snap.count
      return n
    }
    hold(0, 800)
    hold(1, 700)
    expect(hold(0, 800)).toBe(1)
    hold(0.45, 700)
    expect(hold(0, 800)).toBe(1)
    expect(d.deg).toBeCloseTo(DRIVE_TOP, 0)
  })

  it('plays every frame once, in order, however late the clock is', () => {
    const frames = framesFor(SCENARIOS[0]!)
    const p = new Player(frames, 1000)
    // Twice the speed, same frames.
    const fast = new Player(frames, 0, 2)
    expect(fast.due(500).length).toBe(frames.filter((f) => f.t <= 1000).length)
    const got = [...p.due(1500), ...p.due(1500), ...p.due(1e9)]
    expect(got).toHaveLength(frames.length)
    expect(p.done).toBe(true)
    expect(got.every((f, i) => i === 0 || f.t > got[i - 1]!.t)).toBe(true)
  })
  it('zooms in on the body and keeps it on the stage, glitches or not', () => {
    for (const s of SCENARIOS) {
      const b = bodyBox(framesFor(s))
      const r = zoomTo(b, 900, 506, 16 / 9)
      expect(r.x + b.x0 * r.w).toBeGreaterThanOrEqual(0)
      expect(r.x + b.x1 * r.w).toBeLessThanOrEqual(900)
      expect(r.y + b.y0 * r.h).toBeGreaterThan(100)
      expect(r.y + b.y1 * r.h).toBeLessThan(420)
    }
  })
})
