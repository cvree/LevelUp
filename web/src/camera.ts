import type { PoseFrame } from '@readyup/pose-types'
import { PoseClient, toFrame } from '../../src/renderer/src/pose/PoseClient'
import type { PagePose } from './page-pose'

const ANALYSIS_WIDTH = 640
/** Everything the tracker loads, so the wait can show real progress. It then comes out of the browser cache. */
const MODEL = 'mediapipe/models/pose_landmarker_lite.task'
const WASM = { worker: 'mediapipe/wasm/vision_wasm_module_internal.wasm', page: 'mediapipe/wasm/vision_wasm_internal.wasm' }
const TOTAL_BYTES = 12_997_272 + 5_777_746
/** This many failed frames before a single good one means the tracker doesn't work here. */
const GIVE_UP_AFTER = 5

export type CameraProblem = 'denied' | 'none' | 'busy' | 'download' | 'model' | 'unsupported'

export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(problem)
  }
}

/**
 * The pose model sends every frame through WebGL, and older Safaris don't have that off the page. There the model still
 * loads, then fails on each frame, so check first.
 */
function workerCanTrack(): boolean {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return gl !== null
  } catch {
    return false
  }
}

/** Webcam → the app's own pose worker → frames. Pictures live in this tab's memory only. */
export class WebCamera {
  private stream: MediaStream | null = null
  private live = false
  /** Counts loops, so stopping and starting again never leaves two running. */
  private run = 0
  private tracked = false
  private failures = 0
  private readonly pose: PoseClient
  /** The same model on the page's own thread, for browsers where the worker can't track. */
  private page: PagePose | null = null

  constructor(private readonly video: HTMLVideoElement, private readonly onFrame: (f: PoseFrame) => void, private readonly onProblem: (p: CameraProblem) => void) {
    this.pose = new PoseClient((r) => this.got(toFrame(r)), () => undefined, () => this.failed())
  }

  async start(onProgress: (share: number) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported')
    this.live = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } })
      if (!this.live) return stream.getTracks().forEach((t) => t.stop())
      this.stream = stream
    } catch (e) {
      this.live = false
      const name = e instanceof DOMException ? e.name : ''
      throw new CameraError(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'none' : 'busy')
    }
    this.stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (this.live) this.onProblem('busy') })
    this.video.srcObject = this.stream
    await this.video.play()
    if (!this.pose.ready && !this.page) {
      const where = workerCanTrack() ? 'worker' : 'page'
      await this.download([WASM[where], MODEL], onProgress)
      if (where === 'worker') await this.pose.init('lite', 'auto')
      if (!this.pose.ready && !(await this.usePage())) throw new CameraError('model')
    }
    this.failures = 0
    if (this.live) this.loop()
  }

  stop(): void {
    this.live = false
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.video.srcObject = null
  }

  private got(f: PoseFrame): void {
    this.tracked = true
    if (this.live) this.onFrame(f)
  }

  private failed(): void {
    if (this.tracked || ++this.failures !== GIVE_UP_AFTER) return
    if (this.page) return this.onProblem('model')
    void this.usePage().then((ok) => {
      this.failures = 0
      if (!ok && this.live) this.onProblem('model')
    })
  }

  private async usePage(): Promise<boolean> {
    try {
      const { PagePose } = await import('./page-pose')
      this.page = await PagePose.create()
      this.pose.dispose()
      return true
    } catch {
      return false
    }
  }

  private async download(files: string[], onProgress: (share: number) => void): Promise<void> {
    let got = 0
    try {
      await Promise.all(files.map(async (f) => {
        const res = await fetch(f)
        if (!res.ok || !res.body) throw new Error(String(res.status))
        const reader = res.body.getReader()
        for (let c = await reader.read(); !c.done; c = await reader.read()) onProgress(Math.min(1, (got += c.value.length) / TOTAL_BYTES))
      }))
    } catch {
      throw new CameraError('download')
    }
  }

  /** One frame in flight at a time, like the app, so slow machines drop frames instead of lagging behind. */
  private loop(): void {
    const run = ++this.run
    let capturing = false
    const tick = (now: number): void => {
      if (!this.live || run !== this.run) return
      const { videoWidth: w, videoHeight: h } = this.video
      if (w && this.page) {
        try {
          const f = this.page.read(this.video, now)
          if (f) this.got(f)
        } catch {
          this.failed()
        }
      } else if (w && !capturing && !this.pose.isBusy) {
        capturing = true
        createImageBitmap(this.video, { resizeWidth: ANALYSIS_WIDTH, resizeHeight: Math.round((ANALYSIS_WIDTH * h) / w), resizeQuality: 'low' })
          .then((bmp) => void this.pose.submit(bmp, now), () => this.failed())
          .finally(() => { capturing = false })
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
}
