import { night, widgetState, type Ending, type Night } from './model'
import { formatGymRank } from '../../packages/session/src/gym-rank'
import { whileVisible } from './visible'

const OWED_MS = 2200
const REP_MS = 260
const HOLD_MS = 5200

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

/** What each ending does, one line per moment. Numbers come from the app's own code. */
export function beats(ending: Ending, n: Night): string[] {
  const sr = `${n.sr > 0 ? '+' : '−'}${Math.abs(n.sr)} SR`
  const ring = `The end screen says ${ending === 'won' ? 'VICTORY' : 'DEFEAT'}. LevelUp rings: ${n.reps} push-ups.`
  if (ending === 'dodged') {
    return [
      ring,
      `You skip it. ${sr}, and your win streak ends.${formatGymRank(n.after) !== formatGymRank(n.before) ? ` ${formatGymRank(n.before)} becomes ${formatGymRank(n.after)}.` : ''}`,
      'Chat gets to see it.',
      'You still owe the set. It rings again after the next game.'
    ]
  }
  return [
    ring,
    'Hands-free is on, so you just get into position and it starts.',
    `${n.reps} clean ones: ${sr}.${n.parts.some((p) => p.label === 'Tilt into gains') ? ' Paying off a loss earns extra.' : ''}`,
    'Eight seconds later your game is back in front.'
  ]
}

export function match(): void {
  const frame = $<HTMLIFrameElement>('widget')
  const overlay = $('overlay')
  const list = $('beats')
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('#endings button')]
  let ending: Ending = 'lost'
  let n = night(ending)
  let clock = 0
  let shown = ''
  let ready = false

  // replace(), so playing endings doesn't fill up the Back button.
  const reload = (): void => frame.contentWindow?.location.replace(new URL('widget.html', document.baseURI))

  const choose = (e: Ending): void => {
    ending = e
    n = night(e)
    clock = 0
    shown = ''
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.ending === e))
    list.replaceChildren(...beats(e, n).map((t) => Object.assign(document.createElement('li'), { textContent: t })))
    // A fresh widget, so nothing from the last ending counts as news to it.
    ready = false
  }

  const send = (at: 'owed' | 'moving' | 'done', count: number, beat: number): void => {
    const key = `${at} ${count}`
    ;[...list.children].forEach((li, i) => li.classList.toggle('now', i === beat))
    if (key === shown) return
    shown = key
    frame.contentWindow?.postMessage(widgetState(n, at, count, Date.now()), location.origin)
  }

  // The widget says when it's listening.
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || e.data !== 'widget-ready') return
    ready = true
    shown = ''
    clock = 0
  })
  const size = (): void => overlay.style.setProperty('--fit', String(overlay.clientWidth / 960))
  new ResizeObserver(size).observe(overlay)
  size()
  for (const b of buttons) b.onclick = () => {
    choose(b.dataset.ending as Ending)
    reload()
  }
  choose(ending)
  // Lazy, and only now that somebody's listening for it.
  frame.src = 'widget.html'

  whileVisible(overlay, (_now, dt) => {
    if (!ready) return
    clock += dt
    const reps = Math.floor((clock - OWED_MS) / REP_MS)
    if (clock < OWED_MS) return send('owed', 0, 0)
    if (ending === 'dodged') send('done', 0, clock < OWED_MS + 1600 ? 1 : clock < OWED_MS + 3200 ? 2 : 3)
    else if (reps <= n.reps) send('moving', Math.max(0, reps), 1)
    else send('done', n.reps, clock < OWED_MS + n.reps * REP_MS + 2600 ? 2 : 3)
    if (clock > OWED_MS + (ending === 'dodged' ? 0 : n.reps * REP_MS) + HOLD_MS) {
      ready = false
      reload()
    }
  })
}
