/// <reference lib="webworker" />
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { PoseView } from '@readyup/exercise'
import type { FromWorker, ToWorker } from './protocol'

// Runs MediaPipe Pose Landmarker off the UI thread. Frames arrive as transferred ImageBitmaps,
// are processed in memory and closed immediately. Nothing is stored or sent anywhere.
const ctx = self as unknown as DedicatedWorkerGlobalScope
let landmarker: PoseLandmarker | null = null
let lastTs = 0

function post(msg: FromWorker, transfer: Transferable[] = []): void {
  ctx.postMessage(msg, transfer)
}

/** Painted over the parts of the picture the model must not look at. */
const COVER = '#6e6e6e'
let cover: OffscreenCanvas | null = null

/** The frame with everything outside (or inside) a box painted over, so the model can't follow somebody there. */
function covered(bitmap: ImageBitmap, view: PoseView): OffscreenCanvas | ImageBitmap {
  const { width: w, height: h } = bitmap
  if (!cover || cover.width !== w || cover.height !== h) cover = new OffscreenCanvas(w, h)
  const c = cover.getContext('2d')
  if (!c) return bitmap
  const x = Math.floor(view.box.x0 * w)
  const y = Math.floor(view.box.y0 * h)
  const bw = Math.ceil(view.box.x1 * w) - x
  const bh = Math.ceil(view.box.y1 * h) - y
  c.fillStyle = COVER
  if (view.mode === 'only') {
    c.fillRect(0, 0, w, h)
    if (bw > 0 && bh > 0) c.drawImage(bitmap, x, y, bw, bh, x, y, bw, bh)
  } else {
    c.drawImage(bitmap, 0, 0)
    c.fillRect(x, y, bw, bh)
  }
  return cover
}

ctx.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data
  if (msg.type === 'init') {
    const t0 = performance.now()
    try {
      const fileset = await FilesetResolver.forVisionTasks(msg.wasmBase, true)
      landmarker = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: msg.modelUrl, delegate: msg.delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
        // MediaPipe uploads input frames through WebGL even when inference runs on the CPU,
        // and inside a worker it only gets a GL context if we hand it a canvas.
        canvas: new OffscreenCanvas(1, 1)
      })
      post({ type: 'ready', delegate: msg.delegate, variant: msg.variant, loadMs: performance.now() - t0 })
    } catch (err) {
      post({ type: 'init_error', delegate: msg.delegate, message: err instanceof Error ? err.message : String(err) })
    }
    return
  }
  if (msg.type === 'frame') {
    const { bitmap } = msg
    try {
      if (!landmarker) return
      // MediaPipe requires strictly increasing timestamps in VIDEO mode.
      const ts = Math.max(lastTs + 1, Math.round(msg.t))
      lastTs = ts
      const t0 = performance.now()
      const res = landmarker.detectForVideo(msg.view ? covered(bitmap, msg.view) : bitmap, ts)
      const inferenceMs = performance.now() - t0
      const pose = res.landmarks[0]
      let landmarks: Float32Array | null = null
      if (pose && pose.length === 33) {
        landmarks = new Float32Array(33 * 4)
        pose.forEach((l, i) => {
          landmarks![i * 4] = l.x
          landmarks![i * 4 + 1] = l.y
          landmarks![i * 4 + 2] = l.z
          landmarks![i * 4 + 3] = l.visibility ?? 0
        })
      }
      const pose3d = res.worldLandmarks[0]
      const world = landmarks && pose3d?.length === 33 ? Float32Array.from(pose3d.flatMap((l) => [l.x, l.y, l.z])) : null
      const buffers = [landmarks, world].flatMap((a) => (a ? [a.buffer] : []))
      post({ type: 'result', t: msg.t, width: bitmap.width, height: bitmap.height, landmarks, world, inferenceMs }, buffers)
    } catch (err) {
      post({ type: 'frame_error', message: err instanceof Error ? err.message : String(err) })
    } finally {
      bitmap.close()
    }
    return
  }
  if (msg.type === 'close') {
    landmarker?.close()
    landmarker = null
    ctx.close()
  }
}
