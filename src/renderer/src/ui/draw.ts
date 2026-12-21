import { DISPLAY_STABILIZER, PoseStabilizer, exerciseById } from '@readyup/exercise'
import { POSE_CONNECTIONS, type Landmark } from '@readyup/pose-types'
import type { FrameView } from '../engine/engine'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Where a w×h image lands inside a box with object-fit: contain. */
export function containRect(boxW: number, boxH: number, imgW: number, imgH: number): Rect {
  if (!imgW || !imgH) return { x: 0, y: 0, w: boxW, h: boxH }
  const s = Math.min(boxW / imgW, boxH / imgH)
  const w = imgW * s
  const h = imgH * s
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h }
}

const COLORS = { paper: '#eeeae2', ember: '#f39a6b', mist: '#97a1b3', ink: 'rgba(12,15,21,0.78)', floor: 'rgba(238,234,226,0.08)', accent: '#7dfc5b' }

/** The skeleton takes its colours from the design tokens, so it always matches the current look. */
let tokensRead = false
function readTokens(): void {
  if (tokensRead || typeof document === 'undefined') return
  tokensRead = true
  const css = getComputedStyle(document.documentElement)
  const v = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback
  COLORS.accent = v('--gold', COLORS.accent)
  COLORS.ember = v('--ember', COLORS.ember)
  COLORS.paper = v('--paper', COLORS.paper)
}

/** How long the bones stay up (fading) after the tracker loses you for a moment (ms). */
export const BONES_HOLD_MS = 300

/**
 * What the bones on screen show. It starts from the counter's own steadied pose (glitches already
 * thrown out, so the bones and the count always agree), then smooths it for the eye: still when you
 * hold still, quick when you move. When the tracker drops you for a moment, the last pose fades out
 * over BONES_HOLD_MS instead of blinking off and on.
 */
export class BonesSmoother {
  private stab = new PoseStabilizer(DISPLAY_STABILIZER)
  private last: { landmarks: Landmark[]; t: number } | null = null

  reset(): void {
    this.stab.reset()
    this.last = null
  }

  /** @returns the landmarks to draw (or null) and their opacity, 0–1. */
  next(v: FrameView): { landmarks: Landmark[] | null; alpha: number } {
    const pose = v.snap.pose
    const t = v.frame.t
    if (pose) {
      const out = this.stab.update({ t, width: v.frame.width, height: v.frame.height, landmarks: pose }).frame.landmarks
      if (out) this.last = { landmarks: out, t }
      return { landmarks: out, alpha: 1 }
    }
    this.stab.update({ ...v.frame, landmarks: null })
    const held = this.last
    if (!held || t - held.t >= BONES_HOLD_MS || t < held.t) {
      this.last = null
      return { landmarks: null, alpha: 0 }
    }
    return { landmarks: held.landmarks, alpha: 1 - (t - held.t) / BONES_HOLD_MS }
  }
}

/** Extra bones drawn for the look only: neck and spine, from the midpoints. */
const MID = { shoulders: [11, 12], hips: [23, 24], ears: [7, 8] } as const satisfies Record<string, readonly [number, number]>

/**
 * Draws you, as bones: a dark under-stroke so the skeleton reads over any picture, a neon stroke with one
 * glow pass, ringed joints and a head ring. Line widths scale with the picture, so the bones stay bold
 * when the camera fills the window. When mirrored, positions flip but text is drawn unmirrored, so labels
 * always read correctly (the "level content" rule).
 */
/**
 * @param debug draw joints the model predicts outside the picture too. Off for users: bones hanging past the
 *   picture edge make it look as if the webcam isn't fully shown (cv, 2026-12-17). Diagnostics turns it on.
 */
export function drawPose(ctx: CanvasRenderingContext2D, v: FrameView, rect: Rect, mirror: boolean, dpr: number, debug = false): void {
  const lms = v.frame.landmarks
  ctx.save()
  ctx.scale(dpr, dpr)
  if (!debug) {
    ctx.beginPath()
    ctx.rect(rect.x, rect.y, rect.w, rect.h)
    ctx.clip()
  }
  if (v.source === 'sim') {
    ctx.strokeStyle = COLORS.floor
    ctx.lineWidth = 1
    ctx.beginPath()
    const fy = rect.y + rect.h * ((v.frame.height - 90) / v.frame.height)
    ctx.moveTo(rect.x, fy)
    ctx.lineTo(rect.x + rect.w, fy)
    ctx.stroke()
  }
  if (!lms) {
    ctx.restore()
    return
  }
  const P = (i: number): { x: number; y: number; v: number } => {
    const l = lms[i]!
    return { x: rect.x + (mirror ? 1 - l.x : l.x) * rect.w, y: rect.y + l.y * rect.h, v: l.visibility }
  }
  const M = ([a, b]: readonly [number, number]): { x: number; y: number; v: number } => {
    const p = P(a)
    const q = P(b)
    // Side on, one of the pair is hidden; the midpoint still stands for the body, so either side counts.
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, v: Math.max(p.v, q.v) }
  }
  readTokens()
  const u = Math.max(0.8, Math.min(2.6, rect.h / 380))
  const minVis = v.thresholds.minVisibility
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  type Pt = { x: number; y: number; v: number }
  const seen: Array<[Pt, Pt]> = []
  const hidden: Array<[Pt, Pt]> = []
  const bone = (p: Pt, q: Pt): void => void (p.v >= minVis && q.v >= minVis ? seen : hidden).push([p, q])
  for (const [a, b] of POSE_CONNECTIONS) if (a > 10 || b > 10) bone(P(a), P(b))
  const sh = M(MID.shoulders)
  bone(sh, M(MID.hips))
  // Head: a ring around the ears (or the nose, side on), joined to the shoulders by a neck.
  const le = P(7)
  const re = P(8)
  const nose = P(0)
  const earsSeen = le.v >= minVis && re.v >= minVis
  const head = earsSeen ? M(MID.ears) : nose
  const headR = earsSeen ? Math.max(10 * u, Math.hypot(le.x - re.x, le.y - re.y) * 0.85) : Math.max(12 * u, Math.hypot(sh.x - nose.x, sh.y - nose.y) * 0.32)
  const headSeen = head.v >= minVis
  if (headSeen) {
    const d = Math.hypot(sh.x - head.x, sh.y - head.y) || 1
    bone(sh, { x: head.x + ((sh.x - head.x) / d) * headR, y: head.y + ((sh.y - head.y) / d) * headR, v: head.v })
  }
  const path = (segs: Array<[Pt, Pt]>): void => {
    ctx.beginPath()
    for (const [p, q] of segs) {
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(q.x, q.y)
    }
  }

  // Bones the camera can't see: faint dashes, so you know which part to bring into view.
  ctx.setLineDash([3 * u, 5 * u])
  ctx.strokeStyle = 'rgba(151,161,179,0.35)'
  ctx.lineWidth = 1.5 * u
  path(hidden)
  ctx.stroke()
  ctx.setLineDash([])

  // Under-stroke, then neon with one glow pass for the whole skeleton.
  path(seen)
  ctx.strokeStyle = 'rgba(4,8,4,0.6)'
  ctx.lineWidth = 3.4 * u + 4
  ctx.stroke()
  ctx.strokeStyle = COLORS.accent
  ctx.shadowColor = COLORS.accent
  ctx.shadowBlur = 14 * u
  ctx.lineWidth = 3.4 * u
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'
  ctx.lineWidth = Math.max(1, 1.1 * u)
  ctx.stroke()

  if (headSeen) {
    ctx.beginPath()
    ctx.arc(head.x, head.y, headR, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(4,8,4,0.6)'
    ctx.lineWidth = 3.4 * u + 4
    ctx.stroke()
    ctx.strokeStyle = COLORS.accent
    ctx.shadowColor = COLORS.accent
    ctx.shadowBlur = 14 * u
    ctx.lineWidth = 3.4 * u
    ctx.stroke()
    ctx.shadowBlur = 0
  }

  // The limb being measured (arm for push-ups, leg for squats, hip for sit-ups): ember, with its angle.
  const side = v.snap.side
  if (side) {
    const [ja, jb, jc] = exerciseById(v.exerciseId).primaryJoints(side)
    const s = P(ja)
    const e = P(jb)
    const w = P(jc)
    ctx.beginPath()
    ctx.moveTo(s.x, s.y)
    ctx.lineTo(e.x, e.y)
    ctx.lineTo(w.x, w.y)
    ctx.strokeStyle = COLORS.ember
    ctx.shadowColor = COLORS.ember
    ctx.shadowBlur = 16 * u
    ctx.lineWidth = 5 * u
    ctx.stroke()
    ctx.shadowBlur = 0
    const angle = v.snap.signals.primary
    if (angle !== null) label(ctx, `${Math.round(angle)}°`, e.x + 14 * u, e.y - 12 * u, COLORS.ember, u)
  }

  // Joints: dark core, bright ring. Main joints larger than hands and feet.
  const MAIN = new Set([11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28])
  for (let i = 11; i < 33; i++) {
    const p = P(i)
    if (p.v < minVis) continue
    const r = (MAIN.has(i) ? 4.6 : 2.6) * u
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(4,8,4,0.85)'
    ctx.fill()
    ctx.strokeStyle = MAIN.has(i) ? COLORS.paper : COLORS.accent
    ctx.lineWidth = Math.max(1.2, 1.6 * u)
    ctx.stroke()
  }
  ctx.restore()
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, u = 1): void {
  const fs = Math.round(13 * Math.max(1, u * 0.8))
  ctx.font = `600 ${fs}px "IBM Plex Mono", monospace`
  const w = ctx.measureText(text).width
  ctx.fillStyle = COLORS.ink
  ctx.beginPath()
  ctx.roundRect(x - 6, y - fs - 2, w + 12, fs + 8, 4)
  ctx.fill()
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

export interface TracePoint {
  t: number
  v: number | null
  mark?: 'counted' | 'rejected' | 'voided'
}

/** 10-second primary-angle trace with the top and bottom thresholds drawn as dashed lines. */
export function drawTrace(ctx: CanvasRenderingContext2D, pts: TracePoint[], w: number, h: number, top: number, bottom: number, dpr: number): void {
  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, w, h)
  const pad = { l: 34, r: 6, t: 6, b: 6 }
  const lo = 30
  const hi = 185
  const y = (deg: number): number => pad.t + (1 - (deg - lo) / (hi - lo)) * (h - pad.t - pad.b)
  const now = pts.length ? pts[pts.length - 1]!.t : 0
  const x = (t: number): number => pad.l + (1 - (now - t) / 10_000) * (w - pad.l - pad.r)
  ctx.font = '10px "IBM Plex Mono", monospace'
  for (const [deg, color] of [[top, '#8fd3a8'], [bottom, '#f0b566']] as const) {
    ctx.strokeStyle = color
    ctx.setLineDash([4, 4])
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(pad.l, y(deg))
    ctx.lineTo(w - pad.r, y(deg))
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fillText(`${deg}°`, 2, y(deg) + 3)
  }
  ctx.setLineDash([])
  ctx.strokeStyle = '#f39a6b'
  ctx.lineWidth = 1.8
  ctx.beginPath()
  let pen = false
  for (const p of pts) {
    if (p.v === null) {
      pen = false
      continue
    }
    const px = x(p.t)
    const py = y(Math.max(lo, Math.min(hi, p.v)))
    if (pen) ctx.lineTo(px, py)
    else ctx.moveTo(px, py)
    pen = true
  }
  ctx.stroke()
  for (const p of pts) {
    if (!p.mark) continue
    ctx.fillStyle = p.mark === 'counted' ? '#8fd3a8' : p.mark === 'rejected' ? '#f0b566' : '#f08a7e'
    ctx.fillRect(x(p.t) - 1, pad.t, 2, h - pad.t - pad.b)
  }
  ctx.restore()
}
