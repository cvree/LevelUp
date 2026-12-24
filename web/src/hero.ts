import { drawFighter } from './fighter'
import { Driver, zoomTo, type Box } from './lab'
import { Stage, restart, text } from './stage'
import { firstSet } from './model'
import { whileVisible } from './visible'

const TARGET = 3
/** How long the last rep stays on screen before READY covers it. */
const READY_AFTER_MS = 700
/** One small dip after the page settles, so you see it's alive and what the button does. */
const NUDGE = { afterMs: 1100, forMs: 420, depth: 0.4 }

/** Everywhere the body gets to between the top and the bottom of a push-up. */
function reach(): Box {
  const d = new Driver()
  d.target = 1
  const seen = Array.from({ length: 10 }, (_, i) => d.frame(i, 33)).flatMap((f) => f.landmarks ?? []).filter((l) => l.visibility >= 0.5)
  const [xs, ys] = [seen.map((l) => l.x), seen.map((l) => l.y)]
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** The part of the arena the figure may fill. On upright and small screens that's whatever the words leave free. */
function whereToDraw(arena: HTMLElement): () => Box {
  const pitch = arena.querySelector<HTMLElement>('.pitch')!
  let area: Box = { x0: 0, y0: 0, x1: 1, y1: 1 }
  const measure = (): void => {
    const { clientWidth: w, clientHeight: h } = arena
    if (getComputedStyle(arena).getPropertyValue('--figure').trim() === 'under') {
      const bottom = h - Math.min(90, Math.max(54, h * 0.1))
      const top = Math.min(bottom - 40, pitch.offsetTop + pitch.offsetHeight + 26)
      area = { x0: 0.06, y0: top / h, x1: 0.94, y1: bottom / h }
    // A wide, low window has no room under the headline, so the figure moves right of it.
    } else if (w / h > 2.6) area = { x0: 0.51, y0: 0.2, x1: 0.97, y1: 0.84 }
    else area = { x0: 0.38, y0: 0.26, x1: 0.96, y1: 0.85 }
  }
  const watch = new ResizeObserver(measure)
  watch.observe(arena)
  watch.observe(pitch)
  measure()
  return () => area
}

const $ = <T extends Element = HTMLElement>(id: string): T => document.getElementById(id) as unknown as T

/** The top of the page: three push-ups, judged by the app's own counter. Hold to go down, let go to push up. */
export function hero(): void {
  const section = $('hero')
  const arena = $('arena')
  const hold = $<HTMLButtonElement>('hold')
  const driver = new Driver()
  const stage = new Stage($<HTMLCanvasElement>('hero-bones'), 'push_up')
  const box = reach()
  const inside = whereToDraw(arena)
  let missed = 0
  let done = false
  let touched = false

  const press = (down: boolean): void => {
    if (done) return
    if (down) touched = true
    driver.target = down ? 1 : 0
    section.classList.toggle('down', down)
    text($('hold-label'), down ? 'Let go to push up' : 'Hold to go down')
  }

  const reset = (): void => {
    stage.begin('push_up')
    done = false
    missed = 0
    text($('hero-n'), 0)
    text($('hero-say'), 'Your turn. Three push-ups.')
    section.classList.remove('done')
    $('ready').hidden = true
    press(false)
  }

  const finish = (): void => {
    done = true
    driver.target = 0
    window.setTimeout(() => {
      const extra = missed === 0 ? 'Not one bad one.' : missed === 1 ? 'One didn\'t count, and it told you why.' : `${missed} didn't count, and it told you why each time.`
      text($('ready-line'), `Three push-ups, counted by the same code as the app. ${extra} For real ones, your fighter grows its first muscle and your game opens.`)
      drawFighter($<SVGSVGElement>('ready-fighter'), firstSet(TARGET))
      $('ready').hidden = false
      section.classList.add('done')
      $('ready-word').focus({ preventScroll: true })
    }, READY_AFTER_MS)
  }

  const frame = (now: number, dt: number): void => {
    // READY covers the figure.
    if (!$('ready').hidden) return
    const { step, last } = stage.step(driver.frame(now, dt), now)
    if (last && touched) {
      const counted = last.outcome === 'counted'
      if (!counted) missed++
      section.dataset.flash = counted ? 'counted' : 'missed'
      window.setTimeout(() => delete section.dataset.flash, 600)
      text($('hero-live'), counted ? `${last.count} of ${TARGET}` : `Not counted. ${last.message}`)
      if (counted && !done) {
        text($('hero-n'), step.snap.count)
        restart($('hero-n'), 'bump')
        if (step.snap.count >= TARGET) finish()
      }
    }
    // Until somebody touches it, keep the invitation up instead of coaching nobody.
    if (touched && !done) text($('hero-say'), stage.say)
    stage.draw((w, h, f) => zoomTo(box, w, h, f.width / f.height, inside()))
  }
  whileVisible(section, frame)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const dip = (depth: number) => (): void => { if (!touched) driver.target = depth }
    window.setTimeout(dip(NUDGE.depth), NUDGE.afterMs)
    window.setTimeout(dip(0), NUDGE.afterMs + NUDGE.forMs)
  }

  // Only the finger that pressed can let go: a second one resting on the screen changes nothing.
  let holder: number | null = null
  const letGo = (e: PointerEvent): void => {
    if (e.pointerId !== holder) return
    holder = null
    press(false)
  }
  hold.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || holder !== null) return
    holder = e.pointerId
    // Keeps the hold when the finger drifts off the button.
    hold.setPointerCapture(e.pointerId)
    press(true)
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) hold.addEventListener(type, letGo)
  hold.addEventListener('blur', () => {
    holder = null
    press(false)
  })
  // iOS has no contextmenu event: this is what keeps a long press there from picking up text or a magnifier.
  hold.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault() }, { passive: false })
  // A long press on a phone would otherwise open the text menu.
  hold.addEventListener('contextmenu', (e) => e.preventDefault())
  hold.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (!e.repeat) press(true)
  })
  hold.addEventListener('keyup', () => press(false))
  // With a mouse, the picture itself works too. On a touch screen it has to stay free for scrolling.
  arena.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    holder = e.pointerId
    press(true)
  })
  // A click on the picture would take focus from the button, and losing focus lets go.
  arena.addEventListener('mousedown', (e) => e.preventDefault())
  window.addEventListener('pointerup', letGo)
  window.addEventListener('pointercancel', letGo)
  $('again').addEventListener('click', () => {
    reset()
    hold.focus({ preventScroll: true })
  })
}
