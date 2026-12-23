import { SIDE_JOINTS, type PoseFrame, type Side } from '@readyup/pose-types'
import { toPx, type Point, type Point3 } from './geometry'

export interface SidePoints {
  shoulder: Point
  elbow: Point
  wrist: Point
  hip: Point
  knee: Point
  ankle: Point
}

/** Pixel-space joints for one side of the body. */
export function sidePoints(frame: PoseFrame, side: Side): SidePoints {
  const j = SIDE_JOINTS[side]
  const lms = frame.landmarks
  if (!lms) throw new Error('sidePoints() requires landmarks')
  const p = (i: number): Point => {
    const l = lms[i]
    if (!l) throw new Error(`missing landmark ${i}`)
    return toPx(frame, l)
  }
  return { shoulder: p(j.shoulder), elbow: p(j.elbow), wrist: p(j.wrist), hip: p(j.hip), knee: p(j.knee), ankle: p(j.ankle) }
}

export type BodyPoints = Record<keyof SidePoints, Point3>

/**
 * One side of the body in 3D, for judging position: is the body flat, are the legs straight. Those must not depend on
 * where the camera is. Without 3D joints it falls back to the flat picture.
 */
export function bodyPoints(frame: PoseFrame, side: Side): BodyPoints {
  const w = frame.world
  const flat = sidePoints(frame, side)
  const j = SIDE_JOINTS[side]
  const p = (k: keyof SidePoints): Point3 => {
    const l = w?.[j[k]]
    return l ? { x: l.x, y: l.y, z: l.z } : { ...flat[k], z: 0 }
  }
  return { shoulder: p('shoulder'), elbow: p('elbow'), wrist: p('wrist'), hip: p('hip'), knee: p('knee'), ankle: p('ankle') }
}
