import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { UPRIGHT_SCRIPT } from './phone-upright'

interface State { turn: number; cand: number | null; since: number; flat: boolean; sign: number }
interface Sample { x: number; y: number; z: number; screen: number; t: number }
const lib = runInNewContext(`${UPRIGHT_SCRIPT}; ({ luUpright, luCalibrate })`, { Math }) as {
  luUpright: (s: State, m: Sample) => State
  luCalibrate: (sign: number, m: Omit<Sample, 't'>) => number
}

const G = 9.81
/** Gravity readings (W3C sign: the reading points up) for a phone standing on one side. */
const UPRIGHT = { x: 0, y: G, z: 0 }
const TOP_LEFT = { x: G, y: 0, z: 0 } // turned a quarter counter-clockwise: landscape, camera on the left
const TOP_RIGHT = { x: -G, y: 0, z: 0 }
const UPSIDE_DOWN = { x: 0, y: -G, z: 0 }
const FLAT = { x: 0.3, y: 0.4, z: G }
const start: State = { turn: 0, cand: null, since: 0, flat: false, sign: 1 }

/** Feeds the same reading for `ms` and returns where it settles. */
function hold(s: State, g: { x: number; y: number; z: number }, screen: number, ms: number, from = 0): State {
  for (let t = from; t <= from + ms; t += 50) s = lib.luUpright(s, { ...g, screen, t })
  return s
}

describe('auto-upright on the phone page', () => {
  it('leaves the picture alone when the screen already turned with the phone', () => {
    expect(hold(start, UPRIGHT, 0, 2000).turn).toBe(0)
    expect(hold(start, TOP_LEFT, 90, 2000).turn).toBe(0)
    expect(hold(start, TOP_RIGHT, 270, 2000).turn).toBe(0)
    expect(hold(start, TOP_RIGHT, -90, 2000).turn).toBe(0)
  })

  it('turns the picture when rotation lock keeps the screen in portrait', () => {
    // Phone turned counter-clockwise, screen still portrait: the picture has to turn counter-clockwise (270° cw).
    expect(hold(start, TOP_LEFT, 0, 2000).turn).toBe(270)
    expect(hold(start, TOP_RIGHT, 0, 2000).turn).toBe(90)
    expect(hold(start, UPSIDE_DOWN, 0, 2000).turn).toBe(180)
  })

  it('waits for the phone to settle before turning, so a bump never spins the picture', () => {
    let s = hold(start, TOP_LEFT, 0, 400)
    expect(s.turn).toBe(0)
    s = hold(s, UPRIGHT, 0, 100, 450)
    s = hold(s, TOP_LEFT, 0, 400, 600)
    expect(s.turn).toBe(0)
    s = hold(s, TOP_LEFT, 0, 400, 1050)
    expect(s.turn).toBe(270)
  })

  it('keeps going: turn it again and the picture follows again', () => {
    let s = hold(start, TOP_LEFT, 0, 1000)
    s = hold(s, TOP_RIGHT, 0, 1000, 1100)
    expect(s.turn).toBe(90)
    s = hold(s, UPRIGHT, 0, 1000, 2200)
    expect(s.turn).toBe(0)
  })

  it('keeps the last side while the phone lies flat or sits between two sides, and says when it is flat', () => {
    let s = hold(start, TOP_LEFT, 0, 1000)
    s = hold(s, FLAT, 0, 2000, 1100)
    expect(s.turn).toBe(270)
    expect(s.flat).toBe(true)
    const between = { x: G * Math.SQRT1_2, y: G * Math.SQRT1_2, z: 0 } // 45°: neither side
    s = hold(s, between, 0, 2000, 3200)
    expect(s.turn).toBe(270)
    expect(s.flat).toBe(false)
  })

  it('still works leaning back against something (tilted, not flat)', () => {
    const leaning = { x: G * 0.6, y: 0.4, z: G * 0.8 } // landscape, leaning back about 53°
    expect(hold(start, leaning, 0, 1000).turn).toBe(270)
  })

  it('ignores missing or tiny readings', () => {
    expect(hold(start, { x: 0, y: 0, z: 0 }, 0, 1000)).toMatchObject({ turn: 0, flat: false })
  })

  it('learns when a browser reports gravity the other way round, and then turns correctly', () => {
    // Upright in portrait but the reading points down: flip.
    expect(lib.luCalibrate(1, { x: 0, y: -G, z: 0, screen: 0 })).toBe(-1)
    // The screen turned to landscape by itself and the reading agrees: keep.
    expect(lib.luCalibrate(-1, { ...TOP_LEFT, screen: 90 })).toBe(1)
    // Rotation lock on and the phone on its side: nothing to learn from.
    expect(lib.luCalibrate(-1, { ...TOP_LEFT, screen: 0 })).toBe(-1)
    expect(lib.luCalibrate(1, { ...FLAT, screen: 0 })).toBe(1)
    const flipped: State = { ...start, sign: -1 }
    expect(hold(flipped, { x: -G, y: 0, z: 0 }, 0, 1000).turn).toBe(270)
  })
})
