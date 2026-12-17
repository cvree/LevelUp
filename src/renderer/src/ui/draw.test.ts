import { describe, expect, it } from 'vitest'
import type { Landmark } from '@readyup/pose-types'
import { smoothLandmarks } from './draw'

const pose = (dx: number, vis = 1): Landmark[] => Array.from({ length: 33 }, (_, i) => ({ x: 0.3 + i * 0.01 + dx, y: 0.5, z: 0, visibility: vis }))

describe('smoothLandmarks (display only)', () => {
  it('passes the first pose through and clears with no person', () => {
    expect(smoothLandmarks(null, pose(0))?.[11]?.x).toBeCloseTo(0.41)
    expect(smoothLandmarks(pose(0), null)).toBeNull()
  })
  it('glides part of the way towards a small move and keeps the new visibility', () => {
    const out = smoothLandmarks(pose(0, 1), pose(0.02, 0.4), 0.5)!
    expect(out[11]!.x).toBeCloseTo(0.42)
    expect(out[11]!.visibility).toBe(0.4)
  })
  it('snaps to a big jump instead of dragging bones across the picture', () => {
    expect(smoothLandmarks(pose(0), pose(0.4))![11]!.x).toBeCloseTo(0.81)
  })
  it('does not change its inputs', () => {
    const prev = pose(0)
    smoothLandmarks(prev, pose(0.02))
    expect(prev[11]!.x).toBeCloseTo(0.41)
  })
})
