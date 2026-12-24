// Puts the public site together in dist/site: the home page and the Rep Lab at /try/ (web/), the pictures (site/)
// and the pose runtime the Rep Lab needs. Run by `npm run site` and the "Landing page" workflow.
import { cpSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'dist/site')
rmSync(out, { recursive: true, force: true })
cpSync(join(root, 'site'), out, { recursive: true })
await build({ configFile: join(root, 'web/vite.config.ts') })
// Only the light model: the website shouldn't make anyone download the full one.
for (const f of ['wasm', 'models/pose_landmarker_lite.task']) {
  cpSync(join(root, 'src/renderer/public/mediapipe', f), join(out, 'try/mediapipe', f), { recursive: true })
}
// Browsers whose workers can't use WebGL (Safari before 17) track on the page, which needs MediaPipe's non-module build.
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  cpSync(join(root, 'node_modules/@mediapipe/tasks-vision/wasm', f), join(out, 'try/mediapipe/wasm', f))
}
console.log('Site ready in dist/site')
