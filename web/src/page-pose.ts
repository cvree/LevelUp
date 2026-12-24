import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { Landmark, PoseFrame } from '@readyup/pose-types'

const WIDTH = 640

/**
 * The app's pose model without the worker. Only for browsers where the worker can't use WebGL (Safari 16).
 * Same model and settings as src/renderer/src/pose/pose.worker.ts, and pictures stay in memory here too.
 */
export class PagePose {
  private readonly small = document.createElement('canvas')
  private lastVideoTime = -1
  private lastTs = 0

  private constructor(private readonly model: PoseLandmarker) {}

  static async create(onLost: () => void): Promise<PagePose> {
    const canvas = document.createElement('canvas')
    canvas.addEventListener('webglcontextlost', onLost, { once: true })
    const files = await FilesetResolver.forVisionTasks(new URL('mediapipe/wasm', document.baseURI).href)
    return new PagePose(await PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL('mediapipe/models/pose_landmarker_lite.task', document.baseURI).href, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
      canvas
    }))
  }

  /** The pose in the video's current picture, or null when that picture was already read. */
  read(video: HTMLVideoElement, now: number): PoseFrame | null {
    if (video.currentTime === this.lastVideoTime) return null
    this.lastVideoTime = video.currentTime
    const { small } = this
    const height = Math.round((WIDTH * video.videoHeight) / video.videoWidth)
    if (small.width !== WIDTH || small.height !== height) Object.assign(small, { width: WIDTH, height })
    const ctx = small.getContext('2d')
    if (!ctx) throw new Error('No 2D canvas')
    ctx.drawImage(video, 0, 0, WIDTH, height)
    // The model needs whole milliseconds that only go up.
    this.lastTs = Math.max(this.lastTs + 1, Math.round(now))
    const res = this.model.detectForVideo(small, this.lastTs)
    const list = (from: Landmark[] | undefined): Landmark[] | null => (from?.length === 33 ? from.map((l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility })) : null)
    const landmarks = list(res.landmarks[0])
    return { t: now, width: WIDTH, height, landmarks, world: landmarks && list(res.worldLandmarks[0]) }
  }
}
