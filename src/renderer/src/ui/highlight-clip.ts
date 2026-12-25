import { FIGHTER_PARTS, easeOutBack, easeOutCubic, fighterParts, highlightHits, hookCount, type FighterPart, type HighlightCut, type HighlightStory, type Shot } from '@readyup/session'
import { exerciseById } from '@readyup/exercise'
import { chip, clamp01, spaced, text } from './recap-clip'
import { C, TECH, averageGrowth, drawFighterBody, overspray, rng, tagLayer, wall, type TagLayer } from './share-card'

/**
 * Draws one frame of a highlight video (1080×1920). Unlike the weekly recap clip this one does show the camera
 * picture, because the person switched that on and filmed themselves for it. Street look; numbers in Chakra Petch.
 * What lands when is decided in `packages/session/src/highlights.ts`.
 */
export const HL_W = 1080
export const HL_H = 1920
const CX = HL_W / 2
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Landscape footage sits in this band; upright footage fills the frame. */
const BAND = { y: 470, h: 810 }

export interface HighlightAssets {
  story: HighlightStory
  cut: HighlightCut
  /** One loaded, muted video per shot, in the same order. */
  videos: readonly HTMLVideoElement[]
  bg: HTMLCanvasElement
  tag: TagLayer | null
  before: Record<FighterPart, number>
  after: Record<FighterPart, number>
  hits: number[]
}

export function prepareHighlight(story: HighlightStory, cut: HighlightCut, videos: readonly HTMLVideoElement[]): HighlightAssets {
  const bg = Object.assign(document.createElement('canvas'), { width: HL_W, height: HL_H })
  const b = bg.getContext('2d')!
  const r = rng(story.reps * 31 + story.sets)
  wall(b, r, HL_W, HL_H)
  overspray(b, r, 860, 380, 520, C.acid, 0.14)
  overspray(b, r, 200, 1560, 560, C.cyan, 0.08)
  return { story, cut, videos, bg, tag: tagLayer(b, rng(story.sets + 5), story.tag, 900, 230), before: fighterParts(story.before), after: fighterParts(story.after), hits: highlightHits(cut) }
}

/** Starts and stops each shot's video as the clock reaches it. Call once per frame, before drawing. */
export function runVideos(a: HighlightAssets, t: number): void {
  a.cut.shots.forEach((s, i) => {
    const v = a.videos[i]!
    const live = t >= s.start + Math.max(0, -s.from) && t < s.end
    if (live && v.paused && !v.ended) void v.play().catch(() => { /* the first frame stands in */ })
    else if (!live && !v.paused) v.pause()
  })
}

export function drawHighlightFrame(ctx: CanvasRenderingContext2D, a: HighlightAssets, t: number): void {
  const { cut, story } = a
  const hit = a.hits.find((x) => t >= x && t < x + 0.18)
  const shake = hit !== undefined ? (1 - (t - hit) / 0.18) * 14 : 0
  ctx.save()
  ctx.drawImage(a.bg, 0, 0)
  ctx.translate(Math.sin(t * 173) * shake, Math.cos(t * 131) * shake)
  const i = cut.shots.findIndex((s) => t >= s.start && t < s.end)
  if (i >= 0) shot(ctx, a, i, t)
  else if (t < 2) title(ctx, story, t)
  else if (t < cut.at.verdict) growth(ctx, a, t - cut.at.growth)
  else if (t < cut.at.outro) verdict(ctx, a, t - cut.at.verdict)
  else outro(ctx, t - cut.at.outro)
  ctx.restore()

  const cuts = [...cut.shots.map((s) => s.start), cut.at.growth, cut.at.verdict, cut.at.outro]
  const c = cuts.find((x) => t >= x && t < x + 0.12)
  if (c !== undefined) {
    ctx.save()
    ctx.globalAlpha = 0.22 * (1 - (t - c) / 0.12)
    ctx.fillStyle = C.paper
    ctx.fillRect(0, 0, HL_W, HL_H)
    ctx.restore()
  }
}

function title(ctx: CanvasRenderingContext2D, story: HighlightStory, t: number): void {
  text(ctx, spaced(story.range), CX, 420, 44, C.cyan)
  const p = easeOutBack(clamp01(t / 0.35))
  ctx.save()
  ctx.translate(CX, 640)
  ctx.scale(p, p)
  text(ctx, story.title.toUpperCase(), 0, 0, 190, C.paper, { maxWidth: 960 })
  ctx.restore()
  const slam = t >= 1 ? 1 + 0.22 * (1 - easeOutCubic((t - 1) / 0.25)) : 0.9
  ctx.save()
  ctx.translate(CX, 1130)
  ctx.scale(slam, slam)
  text(ctx, String(hookCount(story.reps, t)), 0, 0, 360, C.acid, { glow: C.acid, maxWidth: 960 })
  ctx.restore()
  text(ctx, spaced('Camera-counted reps'), CX, 1250, 48, C.paper)
}

function shot(ctx: CanvasRenderingContext2D, a: HighlightAssets, i: number, t: number): void {
  const s: Shot = a.cut.shots[i]!
  const v = a.videos[i]!
  const since = t - s.hitAt
  const punch = since >= 0 ? 0.09 * (1 - easeOutCubic(since / 0.35)) : 0
  const zoom = 1 + 0.05 * clamp01((t - s.start) / (s.end - s.start)) + punch
  const upright = v.videoHeight > v.videoWidth
  const box = upright ? { x: 0, y: 0, w: HL_W, h: HL_H } : { x: 0, y: BAND.y, w: HL_W, h: BAND.h }

  // Cover the box, zoomed, centred on the body without ever showing past the picture's edge.
  const k = Math.max(box.w / (v.videoWidth || 1), box.h / (v.videoHeight || 1)) * zoom
  const [w, h] = [v.videoWidth * k, v.videoHeight * k]
  const at = (size: number, room: number, f: number): number => Math.min(0, Math.max(room - size, room / 2 - size * f))
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.x, box.y, box.w, box.h)
  ctx.clip()
  ctx.drawImage(v, box.x + at(w, box.w, s.clip.focus.x), box.y + at(h, box.h, s.clip.focus.y), w, h)
  if (since >= 0 && since < 0.25) {
    ctx.globalAlpha = 0.3 * (1 - since / 0.25)
    ctx.fillStyle = C.acid
    ctx.fillRect(box.x, box.y, box.w, box.h)
  }
  ctx.restore()
  if (upright) {
    // Dark enough behind the words to read them over a white wall.
    for (const [y0, y1] of [[0, 560], [HL_H, HL_H - 720]] as const) {
      const g = ctx.createLinearGradient(0, y0, 0, y1)
      g.addColorStop(0, 'rgba(5,6,5,0.92)')
      g.addColorStop(0.7, 'rgba(5,6,5,0.82)')
      g.addColorStop(1, 'rgba(5,6,5,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, Math.min(y0, y1), HL_W, Math.abs(y1 - y0))
    }
  } else {
    ctx.save()
    ctx.fillStyle = C.acid
    ctx.shadowColor = C.acid
    ctx.shadowBlur = 24
    ctx.fillRect(0, box.y - 6, HL_W, 6)
    ctx.fillRect(0, box.y + box.h, HL_W, 6)
    ctx.restore()
  }

  const { clip } = s
  text(ctx, DAYS[new Date(clip.at).getDay()]!.toUpperCase(), CX, 290, 120, C.paper, { maxWidth: 960 })
  text(ctx, spaced(`${clip.reps} ${exerciseById(clip.exerciseId).copy.unit}`), CX, 372, 48, C.acid, { glow: C.acid, maxWidth: 960 })

  // The running count jumps by this set's reps the moment its last one lands.
  const pop = since >= 0 ? 1 + 0.3 * (1 - easeOutCubic(since / 0.3)) : 1
  ctx.save()
  ctx.translate(CX, 1560)
  ctx.scale(pop, pop)
  text(ctx, String(since >= 0 ? s.after : s.before), 0, 0, 230, since >= 0 ? C.acid : C.paper, { maxWidth: 900, ...(since >= 0 ? { glow: C.acid } : {}) })
  ctx.restore()
  text(ctx, spaced('reps and counting'), CX, 1640, 38, C.mist)
  const label = clip.result === 'loss' ? 'TILT PAID' : clip.flawless ? 'FLAWLESS' : clip.result === 'win' ? 'VICTORY LAP' : null
  if (label && since >= 0) chip(ctx, label, CX, upright ? 1300 : BAND.y + BAND.h, clamp01(since / 0.2), C.cyan)

  const n = a.cut.shots.length
  const gap = 12
  const pw = (HL_W - 260 - gap * (n - 1)) / n
  for (let j = 0; j < n; j++) {
    ctx.fillStyle = j < i || (j === i && since >= 0) ? C.acid : 'rgba(238,234,226,0.22)'
    ctx.fillRect(130 + j * (pw + gap), 1720, pw, 10)
  }
}

function growth(ctx: CanvasRenderingContext2D, a: HighlightAssets, u: number): void {
  const { story } = a
  const changed = u >= 1
  text(ctx, spaced(changed ? 'Now' : 'Before'), CX, 330, 60, changed ? C.cyan : C.mist, changed ? { glow: C.cyan } : {})
  const morph = clamp01((u - 1) / 0.35)
  const parts = Object.fromEntries(FIGHTER_PARTS.map((p) => [p.part, a.before[p.part] + (a.after[p.part] - a.before[p.part]) * easeOutBack(morph)])) as Record<FighterPart, number>
  const [g0, g1] = [averageGrowth(story.before), averageGrowth(story.after)]
  const charge = clamp01(u)
  const scale = changed ? 1 + 0.12 * (1 - easeOutCubic((u - 1) / 0.4)) : 1 + 0.04 * charge
  const fh = 900
  ctx.save()
  ctx.translate(CX + (changed ? 0 : Math.sin(u * 90) * 6 * charge * charge), 420 + fh / 2)
  ctx.scale(scale, scale)
  drawFighterBody(ctx, parts, g0 + (g1 - g0) * morph, changed ? story.after.faded : story.before.faded, -fh * (200 / 244) / 2, -fh / 2, fh)
  ctx.restore()
  const up = story.levelAfter !== story.levelBefore
  text(ctx, changed ? (up ? `LV ${story.levelBefore} → LV ${story.levelAfter}` : `LV ${story.levelAfter}`) : `LV ${story.levelBefore}`, CX, 1460, 84, C.paper)
  if (changed && story.newParts.length > 0) chip(ctx, `NEW: ${story.newParts.join(' + ').toUpperCase()}`, CX, 1570, clamp01((u - 1) / 0.22), C.cyan)
}

function verdict(ctx: CanvasRenderingContext2D, a: HighlightAssets, u: number): void {
  const { story, tag } = a
  if (tag) {
    const w = tag.layer.width
    ctx.save()
    ctx.translate(CX - tag.bx - tag.w / 2, 760 - tag.by)
    ctx.rotate(-0.05)
    ctx.beginPath()
    ctx.rect(0, 0, w * easeOutCubic(clamp01(u / 0.45)), tag.layer.height)
    ctx.clip()
    ctx.drawImage(tag.layer, 0, 0)
    ctx.restore()
  }
  if (u < 0.5) return
  text(ctx, story.line, CX, 960, 52, C.paper, { maxWidth: 940 })
  story.stats.forEach((s, i) => {
    const p = clamp01((u - 0.5 - i * 0.25) / 0.18)
    if (p <= 0) return
    ctx.save()
    ctx.globalAlpha = p
    text(ctx, s.value, CX - 30, 1190 + i * 150, 110, C.acid, { align: 'right', maxWidth: 380 })
    text(ctx, spaced(s.label), CX + 10, 1180 + i * 150, 40, C.paper, { align: 'left', maxWidth: 460 })
    ctx.restore()
  })
}

function outro(ctx: CanvasRenderingContext2D, u: number): void {
  ctx.save()
  ctx.globalAlpha = easeOutCubic(clamp01(u / 0.25))
  ctx.font = `700 150px ${TECH}`
  const lw = ctx.measureText('LEVEL').width
  const x0 = CX - (lw + ctx.measureText('UP').width) / 2
  text(ctx, 'LEVEL', x0, 930, 150, C.paper, { align: 'left' })
  text(ctx, 'UP', x0 + lw, 930, 150, C.acid, { align: 'left', glow: C.acid })
  text(ctx, 'Earn your game time.', CX, 1040, 56, C.cyan, { glow: C.cyan })
  ctx.restore()
}
