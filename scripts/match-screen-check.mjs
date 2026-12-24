#!/usr/bin/env node
/**
 * Runs the match-end reader over a real recording, the way the app sees it: one 384x216 frame a second.
 *
 *   node scripts/match-screen-check.mjs <clip.mp4> [--fps 1] [--from 0] [--every] [--crop w:h:x:y]
 *
 * A screenshot works too (png, jpg, webp): it is held for two seconds.
 * --crop cuts the game picture out of a recording that holds more (a phone filming a stream, black bars).
 *
 * Prints each second's read (banner, strokes, rows, spread, height on screen) and where the app would count a match
 * end. Needs ffmpeg on PATH. Frames stay in memory: nothing is written. For tuning on clips the owner shares; the clips
 * themselves never go in the repo (scripts/check-repo.mjs).
 */
import { spawn } from 'node:child_process'
import { endWatchStep, newEndWatch, readEndScreen } from '../packages/session/src/match-screen.ts'

const args = process.argv.slice(2)
const file = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : d }
if (!file) {
  console.error('Usage: node scripts/match-screen-check.mjs <clip.mp4> [--fps 1] [--from 0] [--every]')
  process.exit(2)
}
const fps = opt('fps', 1)
const from = opt('from', 0)
const every = args.includes('--every')
const ci = args.indexOf('--crop')
const crop = ci >= 0 ? `crop=${args[ci + 1]},` : ''
const W = 384
const H = 216
const size = W * H * 4

// A still (a screenshot) is held for two seconds so the two-read rule can see it.
const still = /\.(png|jpe?g|webp|bmp)$/i.test(file) ? ['-loop', '1', '-t', '2'] : []
const ff = spawn('ffmpeg', ['-v', 'error', ...still, '-ss', String(from), '-i', file, '-vf', `${crop}fps=${fps},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'inherit'] })
let buf = Buffer.alloc(0)
let n = 0
let watch = newEndWatch()
const ends = []
const stamp = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`

ff.stdout.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk])
  while (buf.length >= size) {
    const frame = buf.subarray(0, size)
    buf = buf.subarray(size)
    const t = from + n / fps
    n++
    const r = readEndScreen({ width: W, height: H, data: frame, order: 'rgba' })
    // The app's three-minute re-arm is about real matches; a clip can hold several ends close together, so use 20 s.
    const step = endWatchStep(watch, r.banner, t * 1000, 20_000, r.banner ? r.y : undefined)
    watch = step.s
    if (step.ended) ends.push({ t, banner: step.banner })
    if (every || r.banner || step.ended) {
      console.log(`${stamp(t)}  ${(r.banner ?? '-').padEnd(4)}  strokes ${String(r.strokes).padStart(2)}  rows ${String(r.bandRows).padStart(3)}  spread ${r.spread.toFixed(2)}  density ${r.density.toFixed(2)}  y ${r.y.toFixed(2)}  contrast ${Math.round(r.contrast)}${step.ended ? `  <- MATCH END (${step.banner === 'gold' ? 'victory' : 'defeat'})` : ''}`)
    }
  }
})
ff.on('close', (code) => {
  console.log(`\n${n} frames read. ${ends.length} match end${ends.length === 1 ? '' : 's'}: ${ends.map((e) => `${stamp(e.t)} ${e.banner === 'gold' ? 'victory' : 'defeat'}`).join(', ') || 'none'}`)
  process.exit(code ?? 0)
})
