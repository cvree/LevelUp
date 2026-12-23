import type { PoseFrame } from '@readyup/pose-types'
import { PoseClient, type PoseResult } from '../../src/renderer/src/pose/PoseClient'

const ANALYSIS_WIDTH = 640
/** Everything the tracker loads, so the wait can show real progress. It then comes out of the browser cache. */
const FILES = ['mediapipe/wasm/vision_wasm_module_internal.wasm', 'mediapipe/models/pose_landmarker_lite.task'] as const
const TOTAL_BYTES = 12_997_272 + 5_777_746

export type CameraProblem = 'denied' | 'none' | 'busy' | 'download' | 'model' | 'unsupported'

export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(problem)
  }
}

function toFrame(r: PoseResult): PoseFrame {
  const l = r.landmarks
  return {
    t: r.t, width: r.width, height: r.height,
    landmarks: l ? Array.from({ length: l.length / 4 }, (_, i) => ({ x: l[i * 4]!, y: l[i * 4 + 1]!, z: l[i * 4 + 2]!, visibility: l[i * 4 + 3]! })) : null
  }
}

/** Webcam → the app's own pose worker → frames. Pictures live in this tab's memory only. */
export class WebCamera {
  private stream: MediaStream | null = null
  private live = false
  private readonly pose: PoseClient

  constructor(private readonly video: HTMLVideoElement, onFrame: (f: PoseFrame) => void, private readonly onEnded: () => void) {
    this.pose = new PoseClient((r) => { if (this.live) onFrame(toFrame(r)) }, () => undefined)
  }

  async start(onProgress: (share: number) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof OffscreenCanvas === 'undefined') throw new CameraError('unsupported')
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
    this.stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (this.live) this.onEnded() })
    this.video.srcObject = this.stream
    await this.video.play()
    if (!this.pose.ready) {
      await this.download(onProgress)
      await this.pose.init('lite', 'auto')
      if (!this.pose.ready) throw new CameraError('model')
    }
    if (this.live) this.loop()
  }

  stop(): void {
    this.live = false
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.video.srcObject = null
  }

  private async download(onProgress: (share: number) => void): Promise<void> {
    let got = 0
    try {
      await Promise.all(FILES.map(async (f) => {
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
    let capturing = false
    const tick = (now: number): void => {
      if (!this.live) return
      const { videoWidth: w, videoHeight: h } = this.video
      if (w && !capturing && !this.pose.isBusy) {
        capturing = true
        createImageBitmap(this.video, { resizeWidth: ANALYSIS_WIDTH, resizeHeight: Math.round((ANALYSIS_WIDTH * h) / w), resizeQuality: 'low' })
          .then((bmp) => void this.pose.submit(bmp, now), () => undefined)
          .finally(() => { capturing = false })
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
}
