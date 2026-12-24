import { Player, SCENARIOS, bodyBox, framesFor, zoomTo, type Box, type Scenario } from './lab'
import { Stage, restart, text } from './stage'
import { whileVisible } from './visible'

/** Ten reps in about ten seconds. Every frame still goes through both counters. */
const SPEED = 2.5
const AGAIN_MS = 5000

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

export function cheat(): void {
  const screen = $('cheat-screen')
  const pause = $<HTMLButtonElement>('cheat-pause')
  const stage = new Stage($<HTMLCanvasElement>('cheat-bones'), 'push_up')
  const rows = new Map<string, { row: HTMLElement; button: HTMLButtonElement; simple: HTMLElement; ours: HTMLElement }>()
  let current: Scenario = SCENARIOS.find((s) => s.id === 'hips')!
  let player: Player | null = null
  let box: Box = { x0: 0, y0: 0, x1: 1, y1: 1 }
  let clock = 0
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches
  let doneAt = 0

  const setPaused = (p: boolean): void => {
    paused = p
    text(pause, p ? 'Play' : 'Pause')
  }

  const result = (s: Scenario): void => {
    const r = rows.get(s.id)!
    text(r.simple, s.simple)
    text(r.ours, s.fair)
    r.row.classList.toggle('wrong', s.simple !== s.fair)
  }

  const play = (s: Scenario): void => {
    // The one we're leaving goes back to showing its final score.
    result(current)
    current = s
    const frames = framesFor(s)
    // Every fourth frame is plenty to find where the body goes, and a phone notices the difference.
    box = bodyBox(frames.filter((_, i) => i % 4 === 0))
    stage.begin(s.exerciseId)
    clock = 0
    doneAt = 0
    player = new Player(frames, 0, SPEED)
    for (const [id, r] of rows) {
      r.row.classList.toggle('on', id === s.id)
      r.button.setAttribute('aria-pressed', String(id === s.id))
    }
    text($('lesson'), s.blurb)
    if (paused) {
      result(s)
      text($('lesson'), s.lesson)
      const first = player.due(1)
      for (const f of first) stage.step(f, f.t)
      text($('cheat-say'), 'Press Play to watch it.')
    } else {
      const r = rows.get(s.id)!
      text(r.simple, 0)
      text(r.ours, 0)
      r.row.classList.remove('wrong')
    }
  }

  for (const s of SCENARIOS) {
    const row = document.createElement('tr')
    const head = document.createElement('th')
    head.scope = 'row'
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = s.title
    button.onclick = () => {
      setPaused(false)
      play(s)
      // On a phone the picture sits above the list.
      screen.scrollIntoView({ block: 'nearest' })
    }
    head.append(button)
    const cell = (cls: string, value: number): HTMLElement => {
      const td = document.createElement('td')
      td.className = cls
      td.textContent = String(value)
      return td
    }
    const simple = cell('simple', s.simple)
    const ours = cell('ours', s.fair)
    row.append(head, cell('fair', s.fair), simple, ours)
    $('tricks').append(row)
    rows.set(s.id, { row, button, simple, ours })
    result(s)
  }
  pause.onclick = () => {
    const wasPaused = paused
    setPaused(!paused)
    // Reduced motion starts paused on the final score: Play runs it from the top.
    if (wasPaused && clock === 0) play(current)
  }
  setPaused(paused)
  text($('lesson'), paused ? current.lesson : current.blurb)

  whileVisible(screen, (_now, dt) => {
    // The first run is only worked out once somebody gets here, so it doesn't slow down the top of the page.
    if (!player) play(current)
    if (!paused && player) {
      clock += dt
      const r = rows.get(current.id)!
      for (const f of player.due(clock)) {
        const { step, last } = stage.step(f, clock)
        if (last) {
          screen.dataset.flash = last.outcome === 'counted' ? 'counted' : 'missed'
          window.setTimeout(() => delete screen.dataset.flash, 350)
        }
        if (r.ours.textContent !== String(step.snap.count)) restart(r.ours, 'bump')
        text(r.simple, step.simple)
        text(r.ours, step.snap.count)
      }
      text($('cheat-say'), stage.say)
      if (player.done && !doneAt) {
        doneAt = clock
        result(current)
        text($('lesson'), current.lesson)
      } else if (doneAt && clock - doneAt > AGAIN_MS) play(current)
    }
    stage.draw((w, h, f) => zoomTo(box, w, h, f.width / f.height, { x0: 0.07, y0: 0.12, x1: 0.93, y1: 0.7 }))
  })
}
