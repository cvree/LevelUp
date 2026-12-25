import streetFontUrl from '@fontsource/sedgwick-ave-display/files/sedgwick-ave-display-latin-400-normal.woff2?url'
import { fighterParts, type FighterPart, type FighterState, type ShareCard } from '@readyup/session'
import { BONES, FISTS, HEAD, MUSCLES } from './fighter-geometry'

/**
 * Street-style share card, drawn on a canvas at 1200×630 (the size Discord, X and most chats preview well).
 * This is the Street layer from docs/TASTE.md: spray tag, drips, concrete. It is never used on core screens.
 * Only text and the fighter are drawn; no camera frame ever reaches this canvas.
 */
export const CARD_W = 1200
export const CARD_H = 630

export const STREET = '"LevelUp Street"'
export const TECH = '"Chakra Petch"'
export const C = {
  wall: '#0b0d0a',
  wall2: '#151a12',
  acid: 'hsl(113 98% 68%)',
  acidDeep: 'hsl(113 90% 32%)',
  cyan: 'hsl(180 100% 68%)',
  paper: '#eef2e8',
  mist: 'rgba(238,242,232,0.62)',
  outline: '#050605'
}

let streetLoaded: Promise<void> | null = null
/** The Street font loads only when the first card is drawn, so it costs the app nothing at idle. */
export function loadCardFonts(): Promise<void> {
  streetLoaded ??= (async () => {
    try {
      const face = new FontFace('LevelUp Street', `url(${streetFontUrl})`)
      document.fonts.add(await face.load())
    } catch {
      // Falls back to the display font; the card still works.
    }
    await Promise.all([document.fonts.load(`700 40px ${TECH}`), document.fonts.load(`500 20px ${TECH}`)]).catch(() => undefined)
  })()
  return streetLoaded
}

/** Small seeded PRNG so a card looks the same every time it's drawn for the same moment. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seedOf(card: ShareCard): number {
  let h = 2166136261
  for (const ch of `${card.kind}|${card.tag}|${card.line}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h
}

export function wall(ctx: CanvasRenderingContext2D, r: () => number, W = CARD_W, H = CARD_H): void {
  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, C.wall2)
  g.addColorStop(1, C.wall)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // Concrete speckle.
  for (let i = 0; i < Math.round((2600 * W * H) / (CARD_W * CARD_H)); i++) {
    const v = r()
    ctx.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.012 + r() * 0.03})` : `rgba(0,0,0,${0.08 + r() * 0.12})`
    ctx.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2)
  }
  // Faint block lines, like a painted cinder-block wall.
  ctx.strokeStyle = 'rgba(255,255,255,0.025)'
  ctx.lineWidth = 2
  for (let y = 0; y < H; y += 70) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke()
    const off = (y / 70) % 2 === 0 ? 0 : 75
    for (let x = off; x < W; x += 150) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 70); ctx.stroke() }
  }
}

/** A soft overspray cloud, the halo a spray can leaves around a tag. */
export function overspray(ctx: CanvasRenderingContext2D, r: () => number, x: number, y: number, radius: number, color: string, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, color)
  g.addColorStop(1, 'transparent')
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = g
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  ctx.globalAlpha = alpha * 1.6
  ctx.fillStyle = color
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2
    const d = radius * (0.35 + r() * 0.75)
    ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.4, 1.4)
  }
  ctx.restore()
}

export function fitFont(ctx: CanvasRenderingContext2D, text: string, family: string, weight: string, max: number, width: number): number {
  let size = max
  ctx.font = `${weight} ${size}px ${family}`
  while (size > 40 && ctx.measureText(text).width > width) {
    size -= 4
    ctx.font = `${weight} ${size}px ${family}`
  }
  return size
}

/**
 * The throw-up: drawn on its own layer so the highlight only touches paint, and each drip starts at the lowest
 * painted pixel of its column, so it hangs off a letter instead of floating under it.
 */
export interface TagLayer { layer: HTMLCanvasElement; bx: number; by: number; /** Width of the painted word. */ w: number }

function tag(ctx: CanvasRenderingContext2D, r: () => number, text: string, x: number, y: number, width: number, maxSize: number): void {
  const t = tagLayer(ctx, r, text, width, maxSize)
  if (!t) return
  ctx.save()
  ctx.translate(x - t.bx, y - t.by)
  ctx.rotate(-0.05)
  ctx.shadowColor = C.acid
  ctx.shadowBlur = 40
  ctx.drawImage(t.layer, 0, 0)
  ctx.restore()
}

/** Paints a tag once onto its own canvas, so an animation can reuse it every frame. */
export function tagLayer(ctx: CanvasRenderingContext2D, r: () => number, text: string, width: number, maxSize: number): TagLayer | null {
  const size = fitFont(ctx, text, STREET, '400', maxSize, width)
  const layer = document.createElement('canvas')
  layer.width = Math.ceil(width + 80)
  layer.height = Math.ceil(size * 1.9)
  const l = layer.getContext('2d')
  if (!l) return null
  const bx = 24
  const by = Math.round(size * 1.02)
  l.font = `400 ${size}px ${STREET}`
  l.textBaseline = 'alphabetic'
  l.lineJoin = 'round'
  l.fillStyle = C.acidDeep
  l.fillText(text, bx + size * 0.05, by + size * 0.05)
  l.strokeStyle = C.outline
  l.lineWidth = Math.max(8, size * 0.07)
  l.strokeText(text, bx, by)
  l.fillStyle = C.acid
  l.fillText(text, bx, by)
  // Highlight streak, on the paint only.
  l.globalCompositeOperation = 'source-atop'
  l.fillStyle = 'rgba(255,255,255,0.2)'
  l.fillRect(0, by - size * 0.58, layer.width, size * 0.08)
  l.globalCompositeOperation = 'source-over'

  // Drips hang from the lowest bright-green pixel in their column.
  const w = l.measureText(text).width
  const img = l.getImageData(0, 0, layer.width, layer.height).data
  const lowestPaint = (col: number): number | null => {
    for (let yy = layer.height - 1; yy > 0; yy--) {
      const i = (yy * layer.width + col) * 4
      if (img[i + 3]! > 200 && img[i + 1]! > 200 && img[i]! < 200) return yy
    }
    return null
  }
  const drips = 2 + Math.floor(r() * 3)
  const used: number[] = []
  for (let i = 0; i < drips * 3 && used.length < drips; i++) {
    const col = Math.round(bx + w * (0.06 + r() * 0.88))
    if (used.some((u) => Math.abs(u - col) < size * 0.5)) continue
    const top = lowestPaint(col)
    if (top === null) continue
    used.push(col)
    const len = size * (0.28 + r() * 0.5)
    const thick = Math.max(4, size * (0.035 + r() * 0.03))
    l.lineCap = 'round'
    l.strokeStyle = C.outline
    l.lineWidth = thick + 4
    l.beginPath(); l.moveTo(col, top + thick); l.lineTo(col, top + len); l.stroke()
    l.strokeStyle = C.acid
    l.lineWidth = thick
    l.beginPath(); l.moveTo(col, top - 2); l.lineTo(col, top + len); l.stroke()
    l.fillStyle = C.acid
    l.beginPath(); l.arc(col, top + len, thick * 0.9, 0, Math.PI * 2); l.fill()
  }
  return { layer, bx, by, w }
}

/** The number that matters, big and clean in the app's display font, like a sticker slapped next to the tag. */
function badge(ctx: CanvasRenderingContext2D, card: ShareCard, x: number, baseline: number): number {
  ctx.save()
  ctx.font = `700 132px ${TECH}`
  ctx.fillStyle = C.paper
  ctx.shadowColor = C.cyan
  ctx.shadowBlur = 24
  ctx.fillText(card.badge.value, x, baseline)
  ctx.shadowBlur = 0
  ctx.fillText(card.badge.value, x, baseline)
  const w = ctx.measureText(card.badge.value).width
  ctx.restore()
  return w
}

function fighter(ctx: CanvasRenderingContext2D, f: FighterState, x: number, y: number, height: number): void {
  drawFighterBody(ctx, fighterParts(f), averageGrowth(f), f.faded, x, y, height)
}

export function averageGrowth(f: FighterState): number {
  return (f.muscles.legs.growth + f.muscles.arms.growth + f.muscles.chest.growth + f.muscles.core.growth) / 4
}

/** The fighter from part sizes (0..1 each), so an animation can blend two weeks of growth. */
export function drawFighterBody(ctx: CanvasRenderingContext2D, parts: Record<FighterPart, number>, avg: number, faded: boolean, x: number, y: number, height: number, alpha = 1): void {
  const s = height / 244
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)
  ctx.globalAlpha = alpha * (faded ? 0.75 : 1)
  for (const m of MUSCLES) {
    const k = parts[m.part]
    if (k <= 0) continue
    ctx.save()
    ctx.translate(m.cx, m.cy)
    ctx.rotate((m.rot * Math.PI) / 180)
    ctx.beginPath()
    ctx.ellipse(0, 0, m.rx * k, m.ry * k, 0, 0, Math.PI * 2)
    ctx.fillStyle = C.cyan
    ctx.globalAlpha = alpha * (faded ? 0.6 : 1) * (0.55 + 0.4 * k)
    ctx.shadowColor = C.cyan
    ctx.shadowBlur = 18
    ctx.fill()
    ctx.restore()
  }
  ctx.strokeStyle = C.acid
  ctx.fillStyle = C.acid
  ctx.lineWidth = 5 + 2.5 * avg
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.shadowColor = C.acid
  ctx.shadowBlur = 22
  ctx.stroke(new Path2D(BONES))
  ctx.beginPath()
  ctx.arc(HEAD.cx, HEAD.cy, HEAD.r, 0, Math.PI * 2)
  ctx.stroke()
  for (const fist of FISTS) {
    ctx.beginPath()
    ctx.arc(fist.cx, fist.cy, fist.r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function stats(ctx: CanvasRenderingContext2D, card: ShareCard, x: number, y: number, width: number): void {
  const n = card.stats.length
  const gap = 12
  const w = (width - gap * (n - 1)) / n
  card.stats.forEach((st, i) => {
    const bx = x + i * (w + gap)
    ctx.save()
    ctx.translate(bx, y)
    ctx.transform(1, 0, -0.05, 1, 0, 0) // the 3° slot slant from the app
    ctx.fillStyle = 'rgba(5,6,5,0.72)'
    ctx.strokeStyle = 'rgba(125,252,91,0.35)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(0, 0, w, 78, 6)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = C.paper
    ctx.font = `700 ${fitFont(ctx, st.value, TECH, '700', 34, w - 24)}px ${TECH}`
    ctx.fillText(st.value, 14, 40)
    ctx.fillStyle = C.cyan
    ctx.font = `700 14px ${TECH}`
    ctx.fillText(st.label.toUpperCase().split('').join(String.fromCharCode(8202)), 14, 63)
    ctx.restore()
  })
}

/** A small tilted sticker with the fighter's level. */
function sticker(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(0.12)
  ctx.font = `700 26px ${TECH}`
  const w = ctx.measureText(text).width + 28
  ctx.fillStyle = C.cyan
  ctx.shadowColor = C.cyan
  ctx.shadowBlur = 16
  ctx.beginPath(); ctx.roundRect(-w / 2, -22, w, 44, 6); ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = C.outline
  ctx.textAlign = 'center'
  ctx.fillText(text, 0, 9)
  ctx.restore()
}

/** Draws the card. Call `loadCardFonts()` first for the real typefaces. */
export function drawShareCard(canvas: HTMLCanvasElement, card: ShareCard): void {
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const r = rng(seedOf(card))
  wall(ctx, r)
  overspray(ctx, r, 930, 300, 300, C.acid, 0.16)
  overspray(ctx, r, 300, 250, 330, C.cyan, 0.07)

  // Kicker.
  ctx.fillStyle = C.cyan
  ctx.font = `700 26px ${TECH}`
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(card.kicker.split('').join(String.fromCharCode(8202)), 72, 96)

  tag(ctx, r, card.tag, 64, 250, 660, 180)

  const bw = badge(ctx, card, 70, 408)
  const tx = 70 + bw + 28
  ctx.fillStyle = C.cyan
  ctx.font = `700 20px ${TECH}`
  ctx.fillText(card.badge.label.toUpperCase().split('').join(String.fromCharCode(8202)), tx, 350)
  ctx.fillStyle = C.paper
  fitFont(ctx, card.line, TECH, '500', 26, 720 - tx)
  ctx.fillText(card.line, tx, 392)

  stats(ctx, card, 72, 444, 660)

  // Spray-painted floor under the fighter, then the fighter, then a level sticker.
  ctx.save()
  ctx.translate(970, 528)
  ctx.scale(1, 0.12)
  const floor = ctx.createRadialGradient(0, 0, 0, 0, 0, 170)
  floor.addColorStop(0, 'rgba(125,252,91,0.28)')
  floor.addColorStop(1, 'rgba(125,252,91,0)')
  ctx.fillStyle = floor
  ctx.fillRect(-170, -170, 340, 340)
  ctx.restore()
  fighter(ctx, card.fighter, 790, 84, 440)
  sticker(ctx, `LV ${card.level}`, 1086, 470)

  // Wordmark and the honest small print.
  ctx.font = `700 28px ${TECH}`
  ctx.fillStyle = C.paper
  ctx.fillText('LEVEL', 72, 584)
  const lw = ctx.measureText('LEVEL').width
  ctx.fillStyle = C.acid
  ctx.fillText('UP', 72 + lw, 584)
  const mark = lw + ctx.measureText('UP').width
  ctx.font = `500 16px ${TECH}`
  ctx.fillStyle = C.mist
  ctx.fillText('camera-counted reps only  ·  made on my PC', 72 + mark + 28, 582)
}

/** PNG data URL for saving or copying. */
export function cardDataUrl(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png')
}
