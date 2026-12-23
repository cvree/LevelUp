// Puts the public site together in dist/site: the landing page (site/), plus the Rep Lab (web/) at /try/ with the
// pose runtime it needs. Run by `npm run site` and the "Landing page" workflow.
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
console.log('Site ready in dist/site')
