import '@fontsource/chakra-petch/latin-500.css'
import '@fontsource/chakra-petch/latin-700.css'
import '@fontsource/sedgwick-ave-display/latin-400.css'
import '@fontsource-variable/instrument-sans/standard.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import '../../src/renderer/src/styles/tokens.css'
import './try.css'
import { EXERCISE_LIST, exerciseById } from '@readyup/exercise'
import type { PoseFrame } from '@readyup/pose-types'
import { liveHint } from '../../src/renderer/src/engine/hints'
import { containRect, drawTrace } from '../../src/renderer/src/ui/draw'
import { CameraError, WebCamera, type CameraProblem } from './camera'
import { Driver, Player, SCENARIOS, bodyBox, framesFor, zoomTo, type Scenario } from './lab'
import { Stage, fit, restart, text as setText } from './stage'

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const stage = $('stage')
const video = $<HTMLVideoElement>('video')
const trace = $<HTMLCanvasElement>('trace')
const card = $('card')
const pauseBtn = $<HTMLButtonElement>('pause')
const driveBtn = $<HTMLButtonElement>('drive')
const cameraBtn = $<HTMLButtonElement>('camera')
const exercise = $<HTMLSelectElement>('exercise')

type Mode = 'sim' | 'drive' | 'camera'
const CAMERA_TARGET = 5
const FLASH_MS = 600

let mode: Mode = 'sim'
let scenario: Scenario = SCENARIOS[0]!
const figure = new Stage($<HTMLCanvasElement>('bones'), scenario.exerciseId)
let player: Player | null = null
let paused = false
/** Where the simulated body is, so the picture can zoom in on it. */
const plankBox = bodyBox(framesFor(SCENARIOS[0]!))
let box = plankBox
let flashTimer = 0
let shownCount = 0
const driver = new Driver()
/** Time the scenario's clock spent stopped. */
let offset = 0
let restartAt = 0

function text(id: string, value: string | number): void {
  setText($(id), value)
}

/** Starts a fresh count. Every mode goes through here, so nothing leaks from one run to the next. */
function begin(next: Mode, exerciseId: string): void {
  mode = next
  stage.dataset.mode = next
  figure.begin(exerciseId)
  shownCount = 0
  text('n', 0)
  delete stage.dataset.flash
  const def = exerciseById(exerciseId)
  text('of', next === 'camera' ? `of ${CAMERA_TARGET} ${def.copy.unit}` : def.copy.unit)
  $('score').hidden = next === 'camera'
  $('ex-row').hidden = next !== 'camera'
  video.hidden = next !== 'camera'
  driveBtn.setAttribute('aria-pressed', String(next === 'drive'))
  cameraBtn.textContent = next === 'camera' ? 'Turn my camera off' : 'Count me with my camera'
  for (const b of document.querySelectorAll<HTMLElement>('.trick')) b.setAttribute('aria-pressed', String(next === 'sim' && b.dataset.id === scenario.id))
  pauseBtn.hidden = next !== 'sim'
  if (next !== 'camera') {
    camera.stop()
    card.hidden = true
    stage.style.aspectRatio = ''
  }
  score(0)
}

function setPaused(p: boolean): void {
  paused = p
  pauseBtn.textContent = p ? 'Play' : 'Pause'
}

function play(s: Scenario, autoplay = true): void {
  scenario = s
  begin('sim', s.exerciseId)
  text('s-fair', s.fair)
  text('lesson', 'Watch both counts.')
  const frames = framesFor(s)
  box = bodyBox(frames)
  player = new Player(frames, performance.now())
  offset = 0
  setPaused(!autoplay)
  // Paused from the start still shows the figure, not an empty box.
  if (!autoplay) {
    player.due(performance.now()).forEach(step)
    text('say', 'Press Play to start.')
  }
}

function drive(): void {
  begin('drive', 'push_up')
  driver.target = 0
  box = plankBox
  text('s-fair', '?')
  text('lesson', 'Move up and down over the picture, or hold the down arrow. Go all the way down, then all the way up.')
  setPaused(false)
  stage.scrollIntoView({ block: 'nearest' })
}

function score(simple: number): void {
  text('s-us', shownCount)
  text('s-simple', simple)
  $('s-simple').parentElement!.classList.toggle('wrong', mode === 'sim' && player !== null && player.done && simple !== scenario.fair)
}

function step(frame: PoseFrame): void {
  const { step: r, last } = figure.step(frame, performance.now(), mode === 'camera')
  const def = figure.run.counter.exercise
  text('say', figure.say)
  if (last) {
    const counted = last.outcome === 'counted'
    stage.dataset.flash = counted ? 'counted' : 'missed'
    clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => delete stage.dataset.flash, FLASH_MS)
    text('live', counted ? `${last.count} ${def.copy.unit}` : `Not counted. ${last.message}`)
  }
  if (r.snap.count !== shownCount) {
    shownCount = r.snap.count
    text('n', shownCount)
    restart($('n'), 'bump')
    if (mode === 'camera' && shownCount === CAMERA_TARGET) finished()
  }
  score(r.simple)
}

let lastTick = performance.now()
function tick(now: number): void {
  const dt = now - lastTick
  lastTick = now
  if (mode === 'sim' && player) {
    // Pausing (or a hidden tab) stops the scenario's clock instead of skipping ahead.
    if (paused || dt > 500) offset += dt
    else if (!player.done) {
      for (const f of player.due(now - offset)) step(f)
      if (player.done) {
        text('lesson', scenario.lesson)
        restartAt = 0
      }
    } else if (!restartAt) restartAt = now + 6000
    else if (now > restartAt) play(scenario)
  } else if (mode === 'drive') step(driver.frame(now, dt))
  figure.draw((w, h, f) => (mode === 'camera' ? containRect(w, h, f.width, f.height) : zoomTo(box, w, h, f.width / f.height)), mode === 'camera')
  const t = fit(trace)
  const th = figure.run.counter.thresholds
  drawTrace(t.ctx, figure.points, t.w, t.h, th.top, th.bottom, t.dpr)
  requestAnimationFrame(tick)
}

// ---------------------------------------------------------------- camera

const camera = new WebCamera(video, (f) => { if (mode === 'camera') step(f) }, problem)

const PROBLEMS: Record<CameraProblem, [string, string]> = {
  denied: ['Your browser blocked the camera', 'Allow the camera for this site from the address bar, then try again.'],
  none: ['No camera found', 'Plug one in, or open this page on your phone.'],
  busy: ['The camera stopped', 'Another app may be using it. Close that app and try again.'],
  download: ['The pose model didn\'t download', 'Check your connection and try again.'],
  model: ['The tracker couldn\'t start', 'Update your browser or try another one, then come back.'],
  unsupported: ['This browser can\'t do it', 'Open this page in Chrome, Edge or Safari. Browsers inside other apps often block the camera.']
}

function show(title: string, body: string, actions: Array<[string, () => void]> = [], progress = false): void {
  card.replaceChildren()
  const h = document.createElement('h2')
  h.textContent = title
  const p = document.createElement('p')
  p.textContent = body
  card.append(h, p)
  if (progress) {
    const bar = document.createElement('div')
    bar.className = 'bar'
    bar.append(document.createElement('i'))
    card.append(bar)
  }
  const row = document.createElement('div')
  row.className = 'row'
  actions.forEach(([label, fn], i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = i === 0 ? 'btn go' : 'btn'
    b.textContent = label
    b.onclick = fn
    row.append(b)
  })
  if (actions.length) card.append(row)
  card.hidden = false
  text('live', `${title}. ${body}`)
  row.querySelector('button')?.focus()
}

function problem(p: CameraProblem): void {
  camera.stop()
  const [title, body] = PROBLEMS[p]
  show(title, body, [['Try again', () => void startCamera()], ['Back to the tricks', () => play(scenario)]])
}

async function startCamera(): Promise<void> {
  begin('camera', exercise.value)
  stage.scrollIntoView({ block: 'nearest' })
  text('lesson', 'Stand side-on, two or three steps back, with your whole body in the picture.')
  text('say', '')
  show('Starting your camera', 'Your browser will ask first.')
  try {
    const counting = await camera.start((share) => {
      if (!card.querySelector('.bar')) show('Getting the pose model', 'Once. It runs in this tab.', [], true)
      card.querySelector<HTMLElement>('.bar i')!.style.width = `${Math.round(share * 100)}%`
      if (share >= 1) card.querySelector('h2')!.textContent = 'Warming up'
    })
    if (!counting) return
    // A phone held upright gets an upright stage.
    if (video.videoHeight > video.videoWidth) stage.style.aspectRatio = '3 / 4'
    card.hidden = true
    text('say', liveHint(null, figure.run.counter.exercise, figure.run.counter.thresholds))
  } catch (e) {
    if ((mode as Mode) === 'camera') problem(e instanceof CameraError ? e.problem : 'busy')
  }
}

function finished(): void {
  const unit = figure.run.counter.exercise.copy.unit
  text('lesson', `${CAMERA_TARGET} clean ${unit}. In the app, a set like that unlocks your game and grows your fighter.`)
}

// ---------------------------------------------------------------- controls

for (const s of SCENARIOS) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'trick'
  b.dataset.id = s.id
  const name = document.createElement('b')
  name.textContent = s.title
  const blurb = document.createElement('span')
  blurb.textContent = s.blurb
  b.append(name, blurb)
  b.onclick = () => {
    play(s)
    // On a phone the buttons sit below the picture.
    stage.scrollIntoView({ block: 'nearest' })
  }
  $('tricks').append(b)
}
for (const e of EXERCISE_LIST) exercise.add(new Option(e.beta ? `${e.name} (Beta)` : e.name, e.id, e.id === 'squat', e.id === 'squat'))
exercise.onchange = () => { begin('camera', exercise.value) }
pauseBtn.onclick = () => setPaused(!paused)
driveBtn.onclick = () => (mode === 'drive' ? play(scenario) : drive())
cameraBtn.onclick = () => (mode === 'camera' ? play(scenario) : void startCamera())

stage.addEventListener('pointermove', (e) => {
  if (mode !== 'drive') return
  const r = stage.getBoundingClientRect()
  // The middle of the picture is the full range, so nobody has to hit the exact edge.
  driver.target = ((e.clientY - r.top) / r.height - 0.25) / 0.5
})
window.addEventListener('keydown', (e) => {
  if (mode !== 'drive' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
  e.preventDefault()
  driver.target = e.key === 'ArrowDown' ? 1 : 0
})
window.addEventListener('keyup', (e) => {
  if (mode === 'drive' && e.key === 'ArrowDown') driver.target = 0
})
// The browser can keep the page and bring it back later, so leave it on the tricks, not on a dead camera.
window.addEventListener('pagehide', () => { if (mode === 'camera') play(scenario) })

play(scenario, !matchMedia('(prefers-reduced-motion: reduce)').matches)
// "Use my camera" on the home page lands here.
if (location.hash === '#camera') void startCamera()
requestAnimationFrame(tick)
