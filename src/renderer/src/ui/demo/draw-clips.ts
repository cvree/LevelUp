import { exerciseById } from '@readyup/exercise'
import type { FighterPart } from '@readyup/session'
import { drawPose, type Rect } from '../draw'
import { drawFighterBody, rng } from '../share-card'
import { DEMO_MATCHES, matchTime, moveFrames, ringsAfter, type ClipId, type DemoChoices, type MoveFrame } from './clips'

/** Every demo is drawn in a 640×360 space and scaled to the picture. */
export const DEMO_W = 640
export const DEMO_H = 360

type Ctx = CanvasRenderingContext2D
type Tone = 'ink' | 'ink2' | 'slate' | 'line' | 'mist' | 'paper' | 'moon' | 'ember' | 'gold' | 'hype' | 'bad' | 'warn' | 'goldInk'

const VAR: Record<Tone, string> = {
  ink: '--ink', ink2: '--ink-2', slate: '--slate', line: '--line', mist: '--mist', paper: '--paper', moon: '--moon',
  ember: '--ember', gold: '--gold', hype: '--hype', bad: '--bad', warn: '--warn', goldInk: '--gold-ink'
}
let tones: Record<Tone, string> | null = null
/** Colours and fonts come from the design tokens, so the demos always match the app around them. */
function T(): Record<Tone, string> {
  if (!tones) {
    const css = getComputedStyle(document.documentElement)
    tones = Object.fromEntries(Object.entries(VAR).map(([k, v]) => [k, css.getPropertyValue(v).trim()])) as Record<Tone, string>
  }
  return tones
}
const DISPLAY = '"Chakra Petch", sans-serif'
const MONO = '"IBM Plex Mono", monospace'
const BODY = '"Instrument Sans Variable", sans-serif'

// ---------------------------------------------------------------- timing helpers

const clamp = (v: number): number => Math.min(1, Math.max(0, v))
/** 0 before `at`, easing to 1 over `len` seconds. */
const enter = (t: number, at: number, len = 0.35): number => 1 - (1 - clamp((t - at) / len)) ** 3
const between = (t: number, a: number, b: number, len = 0.3): number => enter(t, a, len) * (1 - enter(t, b, len))
const mix = (a: number, b: number, k: number): number => a + (b - a) * k

// ---------------------------------------------------------------- drawing helpers

function box(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill?: string, stroke?: string, lw = 1): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  if (fill) { ctx.fillStyle = fill; ctx.fill() }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke() }
}

function text(ctx: Ctx, s: string, x: number, y: number, o: { size: number; color: string; font?: string; weight?: number; align?: CanvasTextAlign; max?: number }): void {
  ctx.fillStyle = o.color
  ctx.textAlign = o.align ?? 'left'
  ctx.textBaseline = 'alphabetic'
  let size = o.size
  const set = (): void => { ctx.font = `${o.weight ?? 700} ${size}px ${o.font ?? DISPLAY}` }
  set()
  while (o.max && size > 9 && ctx.measureText(s).width > o.max) { size -= 1; set() }
  ctx.fillText(s, x, y)
}

function faded(ctx: Ctx, alpha: number, draw: () => void): void {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.globalAlpha *= clamp(alpha)
  draw()
  ctx.restore()
}

/** Scales what `draw` paints around a point. */
function scaled(ctx: Ctx, x: number, y: number, k: number, draw: () => void): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(k, k)
  ctx.translate(-x, -y)
  draw()
  ctx.restore()
}

function glow(ctx: Ctx, color: string, blur: number, draw: () => void): void {
  ctx.save()
  ctx.shadowColor = color
  ctx.shadowBlur = blur
  draw()
  ctx.restore()
}

function backdrop(ctx: Ctx): void {
  const c = T()
  const g = ctx.createLinearGradient(0, 0, DEMO_W, DEMO_H)
  g.addColorStop(0, c.slate)
  g.addColorStop(1, c.ink)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, DEMO_W, DEMO_H)
}

const BAR = 34
/** LevelUp's place in the taskbar, next to the clock. */
const TRAY = { x: 520, y: DEMO_H - BAR / 2 }

/** A Windows desktop: wallpaper, taskbar, clock, and LevelUp's icon by the clock (`icon` 0–1 is how lit it is). */
function desktop(ctx: Ctx, icon: number, running = false): void {
  const c = T()
  backdrop(ctx)
  ctx.save()
  ctx.globalAlpha = 0.5
  ctx.strokeStyle = c.line
  ctx.lineWidth = 1.5
  for (let i = 0; i < 6; i++) {
    ctx.beginPath()
    ctx.ellipse(470, 340, 70 + i * 62, 44 + i * 46, -0.35, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
  ctx.fillStyle = c.ink
  ctx.fillRect(0, DEMO_H - BAR, DEMO_W, BAR)
  ctx.fillStyle = c.line
  ctx.fillRect(0, DEMO_H - BAR, DEMO_W, 1)
  for (let i = 0; i < 4; i++) {
    box(ctx, 236 + i * 32, DEMO_H - BAR + 8, 18, 18, 4, i === 0 ? c.mist : c.slate, i === 0 ? undefined : c.line)
    if (running && i === 3) { ctx.fillStyle = c.paper; ctx.fillRect(236 + i * 32 + 4, DEMO_H - 4, 10, 2) }
  }
  text(ctx, '7:30 PM', DEMO_W - 14, DEMO_H - 12, { size: 13, color: c.paper, font: BODY, weight: 500, align: 'right' })
  trayIcon(ctx, TRAY.x, TRAY.y, icon)
}

function trayIcon(ctx: Ctx, x: number, y: number, lit: number, size = 18): void {
  const c = T()
  ctx.save()
  ctx.globalAlpha = mix(0.5, 1, lit)
  if (lit > 0) { ctx.shadowColor = c.gold; ctx.shadowBlur = 16 * lit }
  box(ctx, x - size / 2, y - size / 2, size, size, size / 4, c.goldInk, c.gold, 1.5)
  ctx.beginPath()
  ctx.moveTo(x - size * 0.22, y + size * 0.1)
  ctx.lineTo(x, y - size * 0.16)
  ctx.lineTo(x + size * 0.22, y + size * 0.1)
  ctx.lineWidth = size / 9
  ctx.lineCap = 'round'
  ctx.stroke()
  ctx.restore()
}

/** A made-up shooter: skyline, crosshair, a scoreline. No real game's art. */
function game(ctx: Ctx, r: Rect, t: number): void {
  const c = T()
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(r.x, r.y, r.w, r.h, r.w > 600 ? 0 : 6)
  ctx.clip()
  const sky = ctx.createLinearGradient(0, r.y, 0, r.y + r.h)
  sky.addColorStop(0, 'hsl(212 46% 17%)')
  sky.addColorStop(1, 'hsl(200 34% 34%)')
  ctx.fillStyle = sky
  ctx.fillRect(r.x, r.y, r.w, r.h)
  const sway = Math.sin(t * 1.3) * r.w * 0.012
  for (const [seed, base, color, drift] of [[3, 0.42, 'hsl(208 34% 25%)', 0.6], [8, 0.6, 'hsl(208 36% 17%)', 1.4]] as const) {
    const rand = rng(seed)
    ctx.fillStyle = color
    for (let i = -1; i < 11; i++) {
      const h = (0.1 + rand() * 0.24) * r.h
      ctx.fillRect(r.x + (i / 10) * r.w + sway * drift, r.y + r.h * (base + 0.12) - h, r.w * (0.07 + rand() * 0.05), r.h)
    }
  }
  ctx.fillStyle = 'hsl(208 30% 11%)'
  ctx.fillRect(r.x, r.y + r.h * 0.8, r.w, r.h * 0.2)
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const u = r.w / 640
  ctx.strokeStyle = c.paper
  ctx.lineWidth = Math.max(1, 2 * u)
  ctx.beginPath()
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    ctx.moveTo(cx + dx * 5 * u, cy + dy * 5 * u)
    ctx.lineTo(cx + dx * 13 * u, cy + dy * 13 * u)
  }
  ctx.stroke()
  box(ctx, cx - 58 * u, r.y + 12 * u, 116 * u, 24 * u, 4 * u, 'rgba(5,8,12,.6)')
  text(ctx, '2', cx - 34 * u, r.y + 30 * u, { size: 17 * u, color: c.moon, align: 'center' })
  text(ctx, '2', cx + 34 * u, r.y + 30 * u, { size: 17 * u, color: c.bad, align: 'center' })
  box(ctx, r.x + 20 * u, r.y + r.h - 34 * u, 130 * u, 9 * u, 3 * u, 'rgba(255,255,255,.2)')
  box(ctx, r.x + 20 * u, r.y + r.h - 34 * u, (92 + 18 * Math.sin(t * 2)) * u, 9 * u, 3 * u, c.paper)
  ctx.restore()
}

/** A bell that swings while it rings. */
function bell(ctx: Ctx, x: number, y: number, size: number, color: string, swing: number): void {
  ctx.save()
  ctx.translate(x, y - size * 0.5)
  ctx.rotate(swing)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(-size * 0.42, size * 0.78)
  ctx.quadraticCurveTo(-size * 0.3, size * 0.6, -size * 0.3, size * 0.34)
  ctx.bezierCurveTo(-size * 0.3, -size * 0.08, size * 0.3, -size * 0.08, size * 0.3, size * 0.34)
  ctx.quadraticCurveTo(size * 0.3, size * 0.6, size * 0.42, size * 0.78)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, size * 0.88, size * 0.11, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

const swing = (t: number): number => Math.sin(t * 22) * 0.24

function chip(ctx: Ctx, s: string, x: number, y: number, color: string): void {
  const c = T()
  ctx.font = `600 13px ${MONO}`
  const w = ctx.measureText(s).width + 24
  box(ctx, x - w / 2, y - 15, w, 28, 6, c.ink, color, 1.5)
  text(ctx, s, x, y + 4, { size: 13, color, font: MONO, weight: 600, align: 'center' })
}

// ---------------------------------------------------------------- the skeleton

const cache = new Map<string, MoveFrame[]>()
function frames(exerciseId: string): MoveFrame[] {
  let f = cache.get(exerciseId)
  if (!f) cache.set(exerciseId, (f = moveFrames(exerciseId)))
  return f
}

/** Floor exercises are drawn larger: the body is long and low. Each puts the body left of centre, room for the count. */
function bodyRect(exerciseId: string): Rect {
  if (exerciseId === 'squat') return { x: -66, y: 0, w: 640, h: 360 }
  if (exerciseId === 'sit_up') return { x: -60, y: -114, w: 860, h: 484 }
  return { x: -40, y: -86, w: 800, h: 450 }
}

function skeleton(ctx: Ctx, exerciseId: string, ms: number): MoveFrame {
  const c = T()
  const all = frames(exerciseId)
  const f = all[Math.min(all.length - 1, Math.max(0, Math.floor((ms / 1000) * 30)))]!
  const r = bodyRect(exerciseId)
  const floor = r.y + r.h * (630 / 720) + 6
  ctx.fillStyle = c.ink
  ctx.fillRect(0, floor, DEMO_W, DEMO_H - floor)
  ctx.fillStyle = c.line
  ctx.fillRect(0, floor, DEMO_W, 1.5)
  drawPose(ctx, { ...f.view, frame: { ...f.view.frame, landmarks: f.view.snap.pose } }, r, false, 1)
  return f
}

/** The big count, with a short pop when it goes up. */
function count(ctx: Ctx, n: number, sincePop: number, x: number, y: number, size: number): void {
  const c = T()
  const pop = sincePop >= 0 && sincePop < 0.35 ? 1 + 0.28 * (1 - sincePop / 0.35) : 1
  scaled(ctx, x, y - size * 0.35, pop, () => glow(ctx, c.gold, 22, () => text(ctx, String(n), x, y, { size, color: c.gold, align: 'center' })))
}

const NO_PARTS: Record<FighterPart, number> = { biceps: 0, forearms: 0, delts: 0, pecs: 0, traps: 0, abs_upper: 0, abs_middle: 0, abs_lower: 0, obliques: 0, quads: 0, teardrops: 0, calves: 0 }
const GROWN: Record<string, Partial<Record<FighterPart, number>>> = {
  squat: { quads: 0.95, calves: 0.8, teardrops: 0.7 },
  sit_up: { abs_upper: 1, abs_middle: 0.95, abs_lower: 0.8, obliques: 0.6 }
}
const UPPER: Partial<Record<FighterPart, number>> = { biceps: 0.95, pecs: 0.9, delts: 0.75, forearms: 0.7, traps: 0.5 }

function fighter(ctx: Ctx, exerciseId: string, k: number, x: number, y: number, h: number): void {
  const grown = GROWN[exerciseId] ?? UPPER
  const parts = Object.fromEntries(Object.keys(NO_PARTS).map((p) => [p, (grown[p as FighterPart] ?? 0) * k])) as Record<FighterPart, number>
  drawFighterBody(ctx, parts, k * 0.6, false, x - h * (100 / 244), y, h)
}

// ---------------------------------------------------------------- the demos

function loop(ctx: Ctx, t: number, d: DemoChoices): void {
  const c = T()
  if (t < 1.8) {
    game(ctx, { x: 0, y: 0, w: DEMO_W, h: DEMO_H }, t)
    faded(ctx, enter(t, 0.5, 0.25), () => {
      ctx.fillStyle = 'rgba(5,8,12,.62)'
      ctx.fillRect(0, 118, DEMO_W, 124)
      scaled(ctx, 320, 180, mix(1.25, 1, enter(t, 0.5, 0.3)), () => text(ctx, 'MATCH OVER', 320, 200, { size: 58, color: c.paper, align: 'center' }))
    })
    faded(ctx, enter(t, 1.1, 0.25), () => {
      glow(ctx, c.ember, 18, () => bell(ctx, 320, 282, 38, c.ember, swing(t)))
    })
    return
  }
  backdrop(ctx)
  if (t < 4.8) {
    // From the top of the first rep, a touch faster than the lesson that comes next.
    const f = skeleton(ctx, d.exerciseId, 350 + (t - 1.8) * 1130)
    count(ctx, f.count, f.last ? (f.view.frame.t - f.last.at) / 1130 : -1, 545, 168, 120)
    text(ctx, exerciseById(d.exerciseId).copy.unit.toUpperCase(), 545, 200, { size: 15, color: c.mist, font: MONO, weight: 500, align: 'center' })
    return
  }
  const k = enter(t, 5.1, 0.9)
  faded(ctx, enter(t, 4.8, 0.25), () => {
    if (k > 0 && k < 1) glow(ctx, c.hype, 40, () => { ctx.strokeStyle = c.hype; ctx.lineWidth = 3 * (1 - k); ctx.beginPath(); ctx.arc(320, 176, 60 + 150 * k, 0, Math.PI * 2); ctx.stroke() })
    fighter(ctx, d.exerciseId, k, 320, 34, 292)
  })
  faded(ctx, enter(t, 5.6), () => chip(ctx, '+ muscle', 490, 120, c.hype))
}

function move(ctx: Ctx, t: number, d: DemoChoices): void {
  const c = T()
  backdrop(ctx)
  const f = skeleton(ctx, d.exerciseId, t * 1000)
  const since = f.last ? (f.view.frame.t - f.last.at) / 1000 : -1
  const counted = f.last?.event.reason === 'counted'
  count(ctx, f.count, counted ? since : -1, 545, 150, 112)
  if (!f.last) return
  if (counted) faded(ctx, 1 - enter(since, 0.7), () => chip(ctx, 'counted', 545, 186, c.gold))
  else faded(ctx, enter(since, 0), () => chip(ctx, exerciseById(d.exerciseId).cues.deeper.replace(/\.$/, '').toLowerCase(), 545, 186, c.warn))
}

function gameOpen(ctx: Ctx, t: number, d: DemoChoices): void {
  const c = T()
  const watching = enter(t, 3.8)
  desktop(ctx, watching, t >= 1.8)
  faded(ctx, 1 - enter(t, 1.7, 0.2), () => {
    bell(ctx, 320, 140, 64, c.mist, 0)
    ctx.strokeStyle = c.mist
    ctx.lineWidth = 6
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(280, 104)
    ctx.lineTo(mix(280, 362, enter(t, 0.3)), mix(104, 186, enter(t, 0.3)))
    ctx.stroke()
    text(ctx, 'Silent', 320, 236, { size: 24, color: c.paper, align: 'center' })
  })
  const open = enter(t, 1.8, 0.4)
  faded(ctx, open, () => scaled(ctx, 320, 326, mix(0.6, 1, open), () => {
    box(ctx, 90, 24, 460, 284, 8, c.ink, c.line)
    text(ctx, d.game ?? 'Your game', 104, 43, { size: 13, color: c.paper, font: BODY, weight: 600, max: 380 })
    game(ctx, { x: 91, y: 52, w: 458, h: 255 }, t)
  }))
  faded(ctx, watching, () => {
    ctx.strokeStyle = c.gold
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(TRAY.x, TRAY.y, 13 + 16 * ((t * 1.1) % 1), 0, Math.PI * 2)
    ctx.globalAlpha *= 1 - ((t * 1.1) % 1)
    ctx.stroke()
  })
  faded(ctx, watching, () => chip(ctx, 'watching for the match end', 432, 288, c.gold))
}

function when(ctx: Ctx, t: number, d: DemoChoices): void {
  const c = T()
  backdrop(ctx)
  if (d.when.ringOn === 'time') return playTimer(ctx, t, d)
  const ring = ringsAfter(d.when)
  const w = 84
  const gap = 12
  const x0 = (DEMO_W - (w * 6 + gap * 5)) / 2
  DEMO_MATCHES.forEach((result, i) => {
    const at = matchTime(i)
    const x = x0 + i * (w + gap)
    const played = enter(t, at, 0.2)
    const won = result === 'win'
    box(ctx, x, 176, w, 104, 6, c.ink2, c.line, 1.5)
    faded(ctx, 1 - played, () => text(ctx, String(i + 1), x + w / 2, 240, { size: 30, color: c.mist, align: 'center' }))
    faded(ctx, played, () => {
      box(ctx, x, 176, w, 104, 6, c.slate, won ? c.moon : c.bad, 1.5)
      text(ctx, won ? 'WIN' : 'LOSS', x + w / 2, 236, { size: 23, color: won ? c.moon : c.bad, align: 'center' })
    })
    if (!ring[i]) return
    const on = enter(t, at + 0.12, 0.25)
    const ringing = t < at + 0.8
    faded(ctx, on, () => glow(ctx, c.ember, ringing ? 20 : 0, () => bell(ctx, x + w / 2, mix(136, 126, on), 40, c.ember, ringing ? swing(t) : 0)))
  })
  text(ctx, 'YOUR MATCHES', x0, 312, { size: 12, color: c.mist, font: MONO, weight: 500 })
}

function playTimer(ctx: Ctx, t: number, d: DemoChoices): void {
  const c = T()
  const total = d.when.playMinutes
  const p = clamp((t - 0.2) / 2.1)
  const due = p >= 1
  const over = enter(t, 4.2, 0.25)
  game(ctx, { x: 40, y: 60, w: 330, h: 206 }, Math.min(t, 4.2))
  box(ctx, 40, 60, 330, 206, 6, undefined, c.line, 1.5)
  faded(ctx, over, () => {
    ctx.fillStyle = 'rgba(5,8,12,.68)'
    ctx.fillRect(41, 126, 328, 74)
    text(ctx, 'MATCH OVER', 205, 175, { size: 34, color: c.paper, align: 'center' })
  })
  text(ctx, t < 4.2 ? 'MATCH RUNNING' : 'MATCH ENDED', 40, 294, { size: 12, color: c.mist, font: MONO, weight: 500 })
  const [x, y, r] = [500, 163, 78]
  ctx.lineWidth = 12
  ctx.lineCap = 'round'
  ctx.strokeStyle = c.line
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.stroke()
  if (p > 0) glow(ctx, due ? c.ember : c.gold, 16, () => {
    ctx.strokeStyle = due ? c.ember : c.gold
    ctx.beginPath()
    ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p)
    ctx.stroke()
  })
  faded(ctx, 1 - over, () => {
    text(ctx, String(Math.round(total * p)), x, y + 14, { size: 50, color: c.paper, align: 'center' })
    text(ctx, 'min', x, y + 36, { size: 13, color: c.mist, font: MONO, weight: 500, align: 'center' })
  })
  faded(ctx, over, () => glow(ctx, c.ember, 22, () => bell(ctx, x, y - 4, 72, c.ember, swing(t))))
  text(ctx, over > 0 ? 'SET TIME' : due ? 'WAITING FOR THE MATCH' : 'PLAY TIME', x, 294, { size: 12, color: due ? c.ember : c.mist, font: MONO, weight: 500, align: 'center' })
}

function cursor(ctx: Ctx, x: number, y: number): void {
  const c = T()
  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  for (const [px, py] of [[0, 0], [0, 19], [5, 15], [8.5, 22], [12, 20.5], [8.7, 13.5], [14.5, 13]] as const) ctx.lineTo(px, py)
  ctx.closePath()
  ctx.fillStyle = c.paper
  ctx.strokeStyle = c.ink
  ctx.lineWidth = 1.5
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

function hidden(ctx: Ctx, t: number): void {
  const c = T()
  const on = enter(t, 0.25, 0.5)
  const lit = enter(t, 2.2)
  desktop(ctx, lit)
  // An ordinary empty desktop: the point is what isn't there.
  for (let i = 0; i < 3; i++) {
    box(ctx, 26, 26 + i * 66, 34, 34, 6, c.slate, c.line)
    box(ctx, 24, 66 + i * 66, 38, 5, 2, c.line)
  }
  faded(ctx, between(t, 2.2, 4.5), () => {
    ctx.strokeStyle = c.gold
    ctx.lineWidth = 2.5
    glow(ctx, c.gold, 14, () => { ctx.beginPath(); ctx.arc(TRAY.x, TRAY.y, mix(60, 17, lit), 0, Math.PI * 2); ctx.stroke() })
    chip(ctx, 'LevelUp', TRAY.x, TRAY.y - 46, c.gold)
  })
  const go = enter(t, 4.5, 0.7)
  const open = enter(t, 5.3, 0.4)
  faded(ctx, open, () => scaled(ctx, TRAY.x, TRAY.y, mix(0.3, 1, open), () => {
    box(ctx, 130, 40, 380, 246, 8, c.ink2, c.gold, 1.5)
    text(ctx, 'LEVEL', 148, 66, { size: 16, color: c.paper })
    text(ctx, 'UP', 200, 66, { size: 16, color: c.gold })
    ctx.fillStyle = c.line
    ctx.fillRect(131, 78, 378, 1)
    drawFighterBody(ctx, { ...NO_PARTS, ...UPPER }, 0.5, false, 158, 96, 170)
    text(ctx, 'Ready when', 322, 146, { size: 25, color: c.paper })
    text(ctx, 'you are.', 322, 174, { size: 25, color: c.paper })
    box(ctx, 322, 198, 150, 38, 6, c.gold)
    text(ctx, 'Start a set', 397, 223, { size: 16, color: c.goldInk, align: 'center' })
  }))
  if (t > 4.4) cursor(ctx, mix(330, TRAY.x, go), mix(170, TRAY.y, go))
  // The screen coming on.
  if (on < 1) { ctx.fillStyle = c.ink; ctx.globalAlpha = 1 - on; ctx.fillRect(0, 0, DEMO_W, DEMO_H); ctx.globalAlpha = 1 }
}

function camera(ctx: Ctx, t: number, d: DemoChoices): void {
  const c = T()
  backdrop(ctx)
  const floor = 268
  ctx.fillStyle = c.ink
  ctx.fillRect(0, floor, DEMO_W, DEMO_H - floor)
  ctx.fillStyle = c.line
  ctx.fillRect(0, floor, DEMO_W, 1.5)
  // Seen from above and behind: the phone on the left looks across the floor at your side.
  const away = enter(t, 1.9, 0.8)
  const px = mix(250, 92, away)
  const framed = enter(t, 4, 0.4)
  const view = { x: 288, y: 56, w: 282, h: 186 }
  ctx.save()
  const cone = ctx.createLinearGradient(px, 0, view.x, 0)
  cone.addColorStop(0, c.gold)
  cone.addColorStop(1, 'transparent')
  ctx.fillStyle = cone
  ctx.globalAlpha = 0.22
  ctx.beginPath()
  ctx.moveTo(px + 8, 206)
  ctx.lineTo(view.x, view.y)
  ctx.lineTo(view.x, view.y + view.h)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  // What the camera sees. Too close, and your feet and head are cut off.
  box(ctx, view.x, view.y, view.w, view.h, 6, c.ink, framed > 0 ? c.gold : c.line, 2)
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(view.x + 2, view.y + 2, view.w - 4, view.h - 4, 5)
  ctx.clip()
  const k = mix(1.75, 1, away)
  const all = frames(d.exerciseId)
  const f = all[0]!
  const squat = d.exerciseId === 'squat'
  const w = (squat ? 300 : 410) * k
  const h = w * (9 / 16)
  // The middle of the body, as a share of the simulated picture.
  const mid = squat ? { x: 0.41, y: 0.45 } : d.exerciseId === 'sit_up' ? { x: 0.38, y: 0.76 } : { x: 0.42, y: 0.72 }
  drawPose(ctx, { ...f.view, snap: { ...f.view.snap, side: null }, frame: { ...f.view.frame, landmarks: f.view.snap.pose } }, { x: view.x + view.w / 2 - w * mid.x, y: view.y + view.h * (squat ? 0.5 : 0.6) - h * mid.y, w, h }, false, 1)
  ctx.restore()
  text(ctx, 'WHAT IT SEES', view.x, view.y - 12, { size: 12, color: c.mist, font: MONO, weight: 500 })
  // The phone (or webcam) on its stand.
  ctx.strokeStyle = c.mist
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(px, 216)
  ctx.lineTo(px, floor)
  ctx.moveTo(px - 16, floor)
  ctx.lineTo(px + 16, floor)
  ctx.stroke()
  box(ctx, px - 30, 188, 60, 34, 6, c.slate, c.paper, 2)
  glow(ctx, c.gold, 12, () => { ctx.fillStyle = c.gold; ctx.beginPath(); ctx.arc(px + 16, 205, 5, 0, Math.PI * 2); ctx.fill() })
  faded(ctx, enter(t, 2.3), () => {
    ctx.strokeStyle = c.paper
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(px, 300)
    ctx.lineTo(450, 300)
    ctx.moveTo(px, 294)
    ctx.lineTo(px, 306)
    ctx.moveTo(450, 294)
    ctx.lineTo(450, 306)
    ctx.stroke()
    text(ctx, '2–3 m', (px + 450) / 2, 328, { size: 20, color: c.paper, align: 'center' })
  })
  faded(ctx, framed, () => chip(ctx, 'all of you, in frame', view.x + view.w / 2, view.y + view.h + 2, c.gold))
}

/** Draws demo `id` at `t` seconds, filling a canvas of `px` device pixels across. */
export function drawClip(ctx: Ctx, id: ClipId, t: number, d: DemoChoices, px: number): void {
  ctx.setTransform(px / DEMO_W, 0, 0, px / DEMO_W, 0, 0)
  ctx.globalAlpha = 1
  switch (id) {
    case 'loop': return loop(ctx, t, d)
    case 'move': return move(ctx, t, d)
    case 'game': return gameOpen(ctx, t, d)
    case 'when': return when(ctx, t, d)
    case 'hidden': return hidden(ctx, t)
    case 'camera': return camera(ctx, t, d)
  }
}
