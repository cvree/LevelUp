import { describe, expect, it } from 'vitest'
import type { Landmark } from '@readyup/pose-types'
import type { FrameView } from '../engine/engine'
import { BonesSmoother, drawPose } from './draw'

const pose = (dx: number, vis = 1): Landmark[] => Array.from({ length: 33 }, (_, i) => ({ x: 0.3 + i * 0.01 + dx, y: 0.5, z: 0, visibility: vis }))

const view = (t: number, landmarks: Landmark[] | null): FrameView =>
  ({ source: 'live', exerciseId: 'push_up', frame: { t, width: 640, height: 360, landmarks: null }, snap: { pose: landmarks }, thresholds: { minVisibility: 0.6 } }) as unknown as FrameView

describe('BonesSmoother (what the bones show)', () => {
  it('shows the first pose as it is, at full strength', () => {
    const b = new BonesSmoother()
    const out = b.next(view(0, pose(0)))
    expect(out.alpha).toBe(1)
    expect(out.landmarks?.[11]?.x).toBeCloseTo(0.41)
  })
  it('keeps the bones still when the tracker shakes by a pixel or two', () => {
    const b = new BonesSmoother()
    let x = 0
    for (let i = 0; i < 60; i++) x = b.next(view(i * 33, pose(i % 2 ? 0.003 : -0.003))).landmarks![11]!.x
    expect(Math.abs(x - 0.41)).toBeLessThan(0.0015)
  })
  it('follows a real move', () => {
    const b = new BonesSmoother()
    let x = 0
    for (let i = 0; i < 30; i++) x = b.next(view(i * 33, pose(i * 0.004))).landmarks![11]!.x
    expect(x).toBeGreaterThan(0.41 + 29 * 0.004 - 0.02)
  })
  it('fades the last pose out when the tracker drops you for a moment, instead of blinking', () => {
    const b = new BonesSmoother()
    b.next(view(0, pose(0)))
    const mid = b.next(view(150, null))
    expect(mid.landmarks).not.toBeNull()
    expect(mid.alpha).toBeCloseTo(0.5)
    expect(b.next(view(400, null)).landmarks).toBeNull()
  })
  it('does not change its inputs', () => {
    const b = new BonesSmoother()
    const p = pose(0)
    b.next(view(0, p))
    b.next(view(33, pose(0.02)))
    expect(p[11]!.x).toBeCloseTo(0.41)
  })
})

describe('drawPose framing', () => {
  const calls: string[] = []
  const ctx = new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => void calls.push(`${k}(${a.join(',')})`) }) as unknown as CanvasRenderingContext2D
  const view = { source: 'live', frame: { t: 0, width: 640, height: 360, landmarks: null }, thresholds: { minVisibility: 0.6 } } as unknown as Parameters<typeof drawPose>[1]
  it('clips bones to the picture for users, so predicted joints never hang past the edge', () => {
    calls.length = 0
    drawPose(ctx, view, { x: 10, y: 20, w: 300, h: 200 }, false, 1)
    expect(calls).toContain('rect(10,20,300,200)')
    expect(calls).toContain('clip()')
  })
  it('draws everything in the developer view', () => {
    calls.length = 0
    drawPose(ctx, view, { x: 10, y: 20, w: 300, h: 200 }, false, 1, true)
    expect(calls).not.toContain('clip()')
  })
})
