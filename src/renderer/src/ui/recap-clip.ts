import {
  FIGHTER_PARTS, RECAP_H, RECAP_W, easeOutBack, easeOutCubic, fighterParts, hookCount, sceneAt, type FighterPart, type WeeklyRecap
} from '@readyup/session'
import { C, TECH, averageGrowth, drawFighterBody, overspray, rng, tagLayer, wall, type TagLayer } from './share-card'

/**
 * Draws one frame of the weekly recap clip (1080×1920) at time `t` seconds. Deterministic: the same recap and the
 * same `t` give the same picture, so the preview, the poster and the recording all agree. Street layer (it's a
 * marketing moment), numbers in Chakra Petch. Text and the fighter only: no camera frame ever reaches this canvas.
 * Beat timing lives in `packages/session/src/recap.ts`; see docs/design/weekly-recap.md for the plan.
 */

export interface RecapAssets {
  recap: WeeklyRecap
  bg: HTMLCanvasElement
  tag: TagLayer | null
  before: Record<FighterPart, number>
  after: Record<FighterPart, number>
  avgBefore: number
  avgAfter: number
}

const W = RECAP_W
const H = RECAP_H
const CX = W / 2
/** Moments the picture punches (same times as the impact sounds). */
const IMPACTS = [1, 3, 5.5, 6, 6.5, 8]
const CUTS = [1.5, 4.5, 7.5, 9]

/** Paint the expensive layers once: the wall and the spray tag. Call after `loadCardFonts()`. */
export function prepareRecap(recap: WeeklyRecap): RecapAssets {
  const bg = document.createElement('canvas')
  bg.width = W
  bg.height = H
  const b = bg.getContext('2d')!
  const r = rng(recap.week * 7919 + recap.reps)
  wall(b, r, W, H)
  overspray(b, r, 820, 520, 520, C.acid, 0.14)
  overspray(b, r, 220, 1400, 560, C.cyan, 0.07)
  const tag = tagLayer(b, rng(recap.week), recap.verdict.tag, 900, 230)
  return {
    recap, bg, tag,
    before: fighterParts(recap.before), after: fighterParts(recap.after),
    avgBefore: averageGrowth(recap.before), avgAfter: averageGrowth(recap.after)
  }
}

export const spaced = (s: string): string => s.toUpperCase().split('').join(String.fromCharCode(8202))
export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, opts: { weight?: number; align?: CanvasTextAlign; glow?: string; maxWidth?: number } = {}): void {
  ctx.save()
  let px = size
  ctx.font = `${opts.weight ?? 700} ${px}px ${TECH}`
  while (opts.maxWidth && px > 20 && ctx.measureText(s).width > opts.maxWidth) {
    px -= 4
    ctx.font = `${opts.weight ?? 700} ${px}px ${TECH}`
  }
  ctx.textAlign = opts.align ?? 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = color
  if (opts.glow) {
    ctx.shadowColor = opts.glow
    ctx.shadowBlur = size * 0.3
    ctx.fillText(s, x, y)
    ctx.shadowBlur = 0
  }
  ctx.fillText(s, x, y)
  ctx.restore()
}

/** Splits a line into at most two lines that fit `width`. */
function wrap(ctx: CanvasRenderingContext2D, s: string, width: number): string[] {
  if (ctx.measureText(s).width <= width) return [s]
  const words = s.split(' ')
  let best = 1
  let bestDiff = Infinity
  for (let i = 1; i < words.length; i++) {
    const diff = Math.abs(ctx.measureText(words.slice(0, i).join(' ')).width - ctx.measureText(words.slice(i).join(' ')).width)
    if (diff < bestDiff) { best = i; bestDiff = diff }
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')]
}

function header(ctx: CanvasRenderingContext2D, a: RecapAssets): void {
  text(ctx, spaced(`Week ${a.recap.week}  ·  ${a.recap.range}`), CX, 150, 34, C.cyan)
}

function hookLine(ctx: CanvasRenderingContext2D, a: RecapAssets): void {
  ctx.save()
  ctx.font = `700 70px ${TECH}`
  const lines = wrap(ctx, a.recap.hook, 900)
  lines.forEach((l, i) => text(ctx, l, CX, 300 + i * 86, 70, C.paper, { maxWidth: 940 }))
  ctx.restore()
}

/** Hook: the hook line, then the week's camera-counted reps count up and slam. */
function hook(ctx: CanvasRenderingContext2D, a: RecapAssets, t: number): void {
  hookLine(ctx, a)
  const n = hookCount(a.recap.reps, t)
  const slam = t >= 1 ? 1 + 0.22 * (1 - easeOutCubic((t - 1) / 0.25)) : 0.9 + 0.1 * easeOutCubic(t)
  ctx.save()
  ctx.translate(CX, 1060)
  ctx.scale(slam, slam)
  text(ctx, String(n), 0, 0, 380, C.paper, { glow: C.acid, maxWidth: 980 })
  ctx.restore()
  text(ctx, spaced('Camera-counted reps'), CX, 1180, 46, C.acid, { glow: C.acid })
  text(ctx, 'this week. No corrections, no shortcuts.', CX, 1250, 36, C.mist, { weight: 500 })
}

export function chip(ctx: CanvasRenderingContext2D, label: string, cx: number, cy: number, pop: number, color: string): void {
  if (pop <= 0) return
  ctx.save()
  ctx.translate(cx, cy)
  const s = easeOutBack(pop)
  ctx.scale(s, s)
  ctx.rotate(-0.03)
  ctx.font = `700 40px ${TECH}`
  const w = ctx.measureText(label).width + 56
  ctx.fillStyle = color
  ctx.shadowColor = color
  ctx.shadowBlur = 26
  ctx.beginPath(); ctx.roundRect(-w / 2, -38, w, 76, 6); ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = C.outline
  ctx.textAlign = 'center'
  ctx.fillText(label, 0, 14)
  ctx.restore()
}

/** Glow-up: last week's fighter charges up, flashes, and becomes this week's. */
function glowup(ctx: CanvasRenderingContext2D, a: RecapAssets, u: number): void {
  const { recap } = a
  text(ctx, spaced('The glow-up'), CX, 330, 54, C.acid, { glow: C.acid })
  const morph = clamp01((u - 1.5) / 0.35)
  const parts = Object.fromEntries(FIGHTER_PARTS.map((p) => [p.part, a.before[p.part] + (a.after[p.part] - a.before[p.part]) * easeOutBack(morph)])) as Record<FighterPart, number>
  const avg = a.avgBefore + (a.avgAfter - a.avgBefore) * morph
  // Charge: a slow zoom and a growing jitter before the change, a punch after it.
  const charge = clamp01(u / 1.5)
  const scale = u < 1.5 ? 1 + 0.04 * charge : 1 + 0.12 * (1 - easeOutCubic((u - 1.5) / 0.4))
  const jitter = u < 1.5 ? Math.sin(u * 90) * 6 * charge * charge : 0
  const fh = 800
  ctx.save()
  ctx.translate(CX + jitter, 420 + fh / 2)
  ctx.scale(scale, scale)
  if (u >= 1.5) overspray(ctx, rng(3), 0, 0, 380, C.cyan, 0.12 * (1 - morph * 0.5))
  drawFighterBody(ctx, parts, avg, u < 1.5 ? recap.before.faded : recap.after.faded, -fh * (200 / 244) / 2, -fh / 2, fh)
  ctx.restore()

  const before = u < 1.5
  const lv = before ? `LV ${recap.levelBefore}` : recap.levelAfter !== recap.levelBefore ? `LV ${recap.levelBefore} → LV ${recap.levelAfter}` : `LV ${recap.levelAfter}`
  text(ctx, spaced(before ? 'Last week' : 'Now'), CX, 1290, 44, before ? C.mist : C.cyan, { glow: before ? undefined : C.cyan })
  text(ctx, lv, CX, 1370, 64, C.paper)

  const chips = recap.newParts.length > 0
    ? recap.newParts.map((p) => `NEW: ${p.toUpperCase()}`)
    : recap.after.faded && recap.reps === 0 ? ['WENT A LITTLE SOFT'] : recap.reps > 0 ? ['STRONGER THAN LAST WEEK'] : []
  if (chips.length === 0 || u < 1.5) return
  // One chip at a time, each on its own beat, the newest replacing the last.
  const idx = Math.min(chips.length - 1, Math.floor((u - 1.5) / 0.5))
  chip(ctx, chips[idx]!, CX, 1470, clamp01((u - 1.5 - idx * 0.5) / 0.22), C.cyan)
}

/** Stats: day bars rise one by one, then three cards slam in on the beat. */
function stats(ctx: CanvasRenderingContext2D, a: RecapAssets, u: number): void {
  const { recap } = a
  text(ctx, spaced('The week'), CX, 330, 54, C.acid, { glow: C.acid })
  const max = Math.max(1, ...recap.days.map((d) => d.reps))
  const left = 130
  const span = W - 2 * left
  const gap = 26
  const bw = (span - gap * 6) / 7
  const base = 900
  recap.days.forEach((d, i) => {
    const grow = easeOutBack(clamp01((u - i * 0.125) / 0.3))
    const h = Math.max(14, (d.reps / max) * 420) * grow
    const x = left + i * (bw + gap)
    ctx.save()
    ctx.fillStyle = d.met ? C.acid : 'rgba(125,252,91,0.32)'
    if (d.met) { ctx.shadowColor = C.acid; ctx.shadowBlur = 28 }
    ctx.beginPath(); ctx.roundRect(x, base - h, bw, h, 6); ctx.fill()
    ctx.restore()
    text(ctx, d.label, x + bw / 2, base + 56, 38, d.isToday ? C.cyan : C.mist)
    if (recap.bestDay?.key === d.key && grow >= 0.95) text(ctx, String(d.reps), x + bw / 2, base - h - 22, 44, C.paper)
  })

  recap.stats.forEach((s, i) => {
    const p = clamp01((u - 1 - i * 0.5) / 0.18)
    if (p <= 0) return
    const y = 1050 + i * 150
    ctx.save()
    ctx.translate(CX, y + 62)
    const k = 1.6 - 0.6 * easeOutCubic(p)
    ctx.scale(k, k)
    ctx.globalAlpha = p
    ctx.transform(1, 0, -0.05, 1, 0, 0)
    ctx.fillStyle = 'rgba(5,6,5,0.8)'
    ctx.strokeStyle = 'rgba(125,252,91,0.55)'
    ctx.lineWidth = 3
    ctx.beginPath(); ctx.roundRect(-420, -62, 840, 124, 6); ctx.fill(); ctx.stroke()
    ctx.restore()
    if (p < 1) return
    text(ctx, s.value, CX - 380, y + 86, 76, C.paper, { align: 'left', maxWidth: 360 })
    text(ctx, spaced(s.label), CX + 380, y + 80, 34, C.cyan, { align: 'right', maxWidth: 400 })
  })
}

/** Verdict: the spray tag goes up left to right with a mist at the nozzle, then the line under it. */
function verdict(ctx: CanvasRenderingContext2D, a: RecapAssets, u: number): void {
  const { recap, tag } = a
  if (tag) {
    const reveal = easeOutCubic(clamp01(u / 0.45))
    const tw = tag.layer.width
    const x = CX - (tw - tag.bx * 2) / 2 - tag.bx
    const y = 820 - tag.by
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(-0.05)
    ctx.beginPath(); ctx.rect(0, 0, tw * reveal, tag.layer.height); ctx.clip()
    ctx.shadowColor = C.acid
    ctx.shadowBlur = 40
    ctx.drawImage(tag.layer, 0, 0)
    ctx.restore()
    if (reveal < 1) {
      const r = rng(Math.floor(u * 1000))
      ctx.save()
      ctx.fillStyle = C.acid
      for (let i = 0; i < 160; i++) {
        const ang = r() * Math.PI * 2
        const d = r() * 90
        ctx.globalAlpha = 0.25 + r() * 0.5
        ctx.fillRect(x + tw * reveal + Math.cos(ang) * d, 760 + Math.sin(ang) * d * 1.4, 3, 3)
      }
      ctx.restore()
    }
  }
  const line = clamp01((u - 0.5) / 0.25)
  ctx.save()
  ctx.globalAlpha = line
  text(ctx, recap.verdict.line, CX, 1010, 52, C.paper, { maxWidth: 940 })
  ctx.restore()
  const fh = 380
  drawFighterBody(ctx, a.after, a.avgAfter, recap.after.faded, CX - fh * (200 / 244) / 2, 1080, fh)
  if (line > 0) chip(ctx, `LV ${recap.levelAfter}`, CX + 230, 1380, line, C.cyan)
}

function outro(ctx: CanvasRenderingContext2D, a: RecapAssets, u: number): void {
  const p = easeOutCubic(clamp01(u / 0.3))
  ctx.save()
  ctx.globalAlpha = p
  ctx.font = `700 150px ${TECH}`
  const lw = ctx.measureText('LEVEL').width
  const uw = ctx.measureText('UP').width
  const x0 = CX - (lw + uw) / 2
  text(ctx, 'LEVEL', x0, 900, 150, C.paper, { align: 'left' })
  text(ctx, 'UP', x0 + lw, 900, 150, C.acid, { align: 'left', glow: C.acid })
  text(ctx, 'Earn your game time.', CX, 1010, 56, C.cyan, { glow: C.cyan })
  text(ctx, 'camera-counted reps only  ·  made on my PC', CX, 1090, 34, C.mist, { weight: 500 })
  ctx.restore()
}

/** One frame at `t` seconds (0..10). */
export function drawRecapFrame(ctx: CanvasRenderingContext2D, a: RecapAssets, t: number): void {
  const { scene, since } = sceneAt(t)
  // A small decaying shake on every impact.
  const hit = IMPACTS.find((x) => t >= x && t < x + 0.16)
  const shake = hit !== undefined ? (1 - (t - hit) / 0.16) * 14 : 0
  ctx.save()
  ctx.drawImage(a.bg, 0, 0)
  ctx.translate(Math.sin(t * 173) * shake, Math.cos(t * 131) * shake)
  header(ctx, a)
  if (scene === 'hook') hook(ctx, a, t)
  else if (scene === 'glowup') glowup(ctx, a, since)
  else if (scene === 'stats') stats(ctx, a, since)
  else if (scene === 'verdict') verdict(ctx, a, since)
  else outro(ctx, a, since)
  ctx.restore()

  // Flash on each cut.
  const cut = CUTS.find((x) => t >= x && t < x + 0.12)
  if (cut !== undefined) {
    ctx.save()
    ctx.globalAlpha = 0.16 * (1 - (t - cut) / 0.12)
    ctx.fillStyle = C.paper
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
  // The last 0.4 s dips to the bare wall, then the hook frame comes up, so the clip loops without a seam.
  if (t > 9.6) {
    ctx.save()
    ctx.globalAlpha = clamp01((t - 9.6) / 0.2)
    ctx.drawImage(a.bg, 0, 0)
    ctx.globalAlpha = 1
    header(ctx, a)
    if (t > 9.8) {
      ctx.globalAlpha = clamp01((t - 9.8) / 0.2)
      hook(ctx, a, 0)
    }
    ctx.restore()
  }
}

/** The still shown instead of the animation under reduced motion: the verdict, fully drawn. */
export const POSTER_T = 8.7
