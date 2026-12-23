import { describe, expect, it } from 'vitest'
import { HoldToStart, exerciseById, setupChecks, setupReady, type SetupCheck } from '@readyup/exercise'
import { presetFrames } from '@readyup/sim'
import type { PoseFrame } from '@readyup/pose-types'

const byId = (c: SetupCheck[]): Record<string, SetupCheck> => Object.fromEntries(c.map((x) => [x.id, x]))
const pushUp = exerciseById('push_up')
const frame = presetFrames('full_normal')[5]!

describe('camera setup checks', () => {
  it('passes for a well-framed side-on push-up position in good light', () => {
    const c = byId(setupChecks({ frame, def: pushUp, luma: 120, minVisibility: 0.6 }))
    expect(Object.values(c).every((x) => x.pass)).toBe(true)
  })
  it('asks the person to step into view when nobody is detected', () => {
    const c = byId(setupChecks({ frame: { ...frame, landmarks: null }, def: pushUp, luma: 120, minVisibility: 0.6 }))
    expect(c.in_frame!.pass).toBe(false)
    expect(c.in_frame!.hint).toMatch(/Step into view/)
  })
  it('names body parts the tracker cannot see, and blocks', () => {
    const lms = frame.landmarks!.map((l, i) => ([15, 16, 17, 18, 19, 20, 21, 22].includes(i) ? { ...l, visibility: 0.2 } : l))
    const checks = setupChecks({ frame: { ...frame, landmarks: lms }, def: pushUp, luma: 120, minVisibility: 0.6 })
    expect(byId(checks).in_frame!.pass).toBe(false)
    expect(byId(checks).in_frame!.hint).toMatch(/I can't see your hands\. Tilt the camera down/)
    expect(setupReady(checks)).toBe(false)
  })
  it('is never stricter than the counter: hands just past the edge are advice, not a block', () => {
    const lms = frame.landmarks!.map((l, i) => ([15, 16, 17, 18, 19, 20, 21, 22].includes(i) ? { ...l, y: 1.1 } : l))
    const checks = setupChecks({ frame: { ...frame, landmarks: lms }, def: pushUp, luma: 120, minVisibility: 0.6 })
    const c = byId(checks)
    expect(c.in_frame!.pass).toBe(true)
    expect(c.in_frame!.advice).toBe(true)
    expect(c.in_frame!.hint).toMatch(/hands are at the edge\. Good enough to count/)
    expect(setupReady(checks)).toBe(true)
  })
  it('treats darkness as advice', () => {
    const c = byId(setupChecks({ frame, def: pushUp, luma: 20, minVisibility: 0.6 }))
    expect(c.lighting!.pass).toBe(true)
    expect(c.lighting!.advice).toBe(true)
    expect(c.lighting!.hint).toMatch(/a light in front of you helps/)
  })
  it('flags a body that is too small (too far away) or too large (too close)', () => {
    const shrink = (k: number): PoseFrame => ({ ...frame, landmarks: frame.landmarks!.map((l) => ({ ...l, x: 0.5 + (l.x - 0.5) * k, y: 0.5 + (l.y - 0.5) * k })) })
    expect(byId(setupChecks({ frame: shrink(0.4), def: pushUp, luma: 120, minVisibility: 0.6 })).distance!.hint).toMatch(/Moving a little closer/)
    expect(byId(setupChecks({ frame: shrink(2.6), def: pushUp, luma: 120, minVisibility: 0.6 })).distance!.advice).toBe(true)
  })
  it('advises a side-on view when facing the camera, but never blocks a set that would count', () => {
    const lms = frame.landmarks!.map((l, i) => (i === 12 ? { ...l, x: l.x + 0.35 } : l))
    const c = byId(setupChecks({ frame: { ...frame, landmarks: lms }, def: pushUp, luma: 120, minVisibility: 0.6 }))
    expect(c.angle).toMatchObject({ pass: true, advice: true })
    expect(c.angle!.hint).toMatch(/side view is even steadier/)
  })
  it('asks for the head to be in view', () => {
    const lms = frame.landmarks!.map((l, i) => (i <= 10 ? { ...l, visibility: 0.1 } : l))
    expect(byId(setupChecks({ frame: { ...frame, landmarks: lms }, def: pushUp, luma: 120, minVisibility: 0.6 })).head!.pass).toBe(false)
  })
})

describe('hands-free start', () => {
  it('counts down while ready and reaches zero after the hold', () => {
    const h = new HoldToStart(2000, 600)
    expect(h.update(0, false)).toBeNull()
    expect(h.update(100, true)).toBe(2000)
    expect(h.update(1100, true)).toBe(1000)
    expect(h.update(2100, true)).toBe(0)
  })
  it('ignores a short tracking blip but restarts after a real change', () => {
    const h = new HoldToStart(2000, 600)
    h.update(0, true)
    h.update(500, false)
    expect(h.update(900, true)).toBe(1100)
    h.update(1000, false)
    expect(h.update(1700, false)).toBeNull()
    expect(h.update(1800, true)).toBe(2000)
  })
})
