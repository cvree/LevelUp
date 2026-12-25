import { MAX_FILM_SECONDS } from '@readyup/session'
import { BonesSmoother, containRect, drawPose } from '../ui/draw'
import { pickRecapMime } from '../ui/recap-record'
import type { Engine, FrameView } from './engine'

const FPS = 30
const LONG_SIDE = 960
const BITRATE = 4_000_000

export interface Footage {
  bytes: Uint8Array
  /** Seconds into the footage at which each rep counted. */
  hits: number[]
  seconds: number
  focus: { x: number; y: number }
}

/**
 * Films the end of one set for the highlight video: the picture with your bones on it (or the bones alone), never
 * sound. It lives in memory until the set is done; `cancel` drops it. Starts with the first frame it can draw.
 */
export class SetFilm {
  private readonly canvas = document.createElement('canvas')
  private readonly bones = new BonesSmoother()
  private readonly unsubscribe: () => void
  private last: FrameView | null = null
  private alpha = 1
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private startedAt = 0
  private hits: number[] = []
  private body = { x: 0, y: 0, n: 0 }
  private readonly timer: number

  constructor(private readonly engine: Engine, private readonly look: 'camera' | 'bones', private readonly allowSim: boolean, private readonly onStart: () => void) {
    this.unsubscribe = engine.subscribe((v) => {
      if (this.last && this.last.source !== v.source) this.bones.reset()
      const shown = this.bones.next(v)
      this.alpha = shown.alpha
      this.last = { ...v, frame: { ...v.frame, landmarks: shown.landmarks } }
      if (!shown.landmarks) return
      const [a, b] = [shown.landmarks[11]!, shown.landmarks[24]!]
      this.body = { x: this.body.x + (a.x + b.x) / 2, y: this.body.y + (a.y + b.y) / 2, n: this.body.n + 1 }
    })
    this.timer = window.setInterval(() => this.frame(), 1000 / FPS)
  }

  /** A rep just counted. */
  hit(): void {
    if (this.recorder) this.hits.push((performance.now() - this.startedAt) / 1000)
  }

  cancel(): void {
    window.clearInterval(this.timer)
    this.unsubscribe()
    const r = this.recorder
    this.recorder = null
    if (r && r.state !== 'inactive') r.stop()
    r?.stream.getTracks().forEach((t) => t.stop())
    this.chunks = []
  }

  /** Stops filming and hands over the footage, or null when no rep was caught. */
  async finish(): Promise<Footage | null> {
    const r = this.recorder
    const { hits, chunks, body } = this
    const seconds = (performance.now() - this.startedAt) / 1000
    if (!r || r.state === 'inactive' || hits.length === 0) { this.cancel(); return null }
    const done = new Promise<void>((resolve) => { r.onstop = () => resolve() })
    this.cancelKeeping(r)
    await done
    const mid = (sum: number): number => (body.n ? Math.min(1, Math.max(0, sum / body.n)) : 0.5)
    return { bytes: new Uint8Array(await new Blob(chunks).arrayBuffer()), hits, seconds, focus: { x: mid(body.x), y: mid(body.y) } }
  }

  private cancelKeeping(r: MediaRecorder): void {
    window.clearInterval(this.timer)
    this.unsubscribe()
    this.recorder = null
    r.stop()
    r.stream.getTracks().forEach((t) => t.stop())
  }

  private frame(): void {
    const video = this.engine.picture
    const sim = this.last?.source === 'sim' && this.allowSim
    if (!video && !sim) return
    const [w, h] = video ? [video.videoWidth, video.videoHeight] : [this.last!.frame.width, this.last!.frame.height]
    const ctx = this.canvas.getContext('2d')
    if (!ctx) return
    if (!this.recorder) {
      const k = Math.min(1, LONG_SIDE / Math.max(w, h))
      this.canvas.width = 2 * Math.round((w * k) / 2)
      this.canvas.height = 2 * Math.round((h * k) / 2)
    }
    const { width: W, height: H } = this.canvas
    const rect = containRect(W, H, w, h)
    if (video && this.look === 'camera') {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, H)
      ctx.drawImage(video, rect.x, rect.y, rect.w, rect.h)
    } else backdrop(ctx, W, H)
    if (this.last) {
      ctx.globalAlpha = this.alpha
      drawPose(ctx, this.last, rect, false, 1)
      ctx.globalAlpha = 1
    }
    // Resting in the last reps: start over, so the footage stays short and ends on the finish.
    if (this.recorder && performance.now() - this.startedAt > MAX_FILM_SECONDS * 1000) {
      const old = this.recorder
      this.recorder = null
      old.ondataavailable = null
      old.stop()
      old.stream.getTracks().forEach((t) => t.stop())
    }
    if (!this.recorder) this.start()
  }

  private start(): void {
    const mime = pickRecapMime()
    if (!mime) return
    const r = new MediaRecorder(this.canvas.captureStream(FPS), { mimeType: mime.replace(/,(mp4a\.40\.2|opus)$/, ''), videoBitsPerSecond: BITRATE })
    const chunks: Blob[] = []
    r.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }
    r.start(500)
    this.recorder = r
    this.chunks = chunks
    this.hits = []
    this.body = { x: 0, y: 0, n: 0 }
    this.startedAt = performance.now()
    this.onStart()
  }
}

/** Behind the bones when the camera picture stays out of it: dark ink with a floor of light. */
function backdrop(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const g = ctx.createRadialGradient(W / 2, H * 0.6, 0, W / 2, H * 0.6, W * 0.7)
  g.addColorStop(0, '#16301a')
  g.addColorStop(1, '#070d07')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = 'rgba(125,252,91,0.10)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 1; i < 12; i++) { ctx.moveTo((W * i) / 12, 0); ctx.lineTo((W * i) / 12, H) }
  for (let y = W / 12; y < H; y += W / 12) { ctx.moveTo(0, y); ctx.lineTo(W, y) }
  ctx.stroke()
}
