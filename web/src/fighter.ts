import { fighterParts, type FighterState } from '../../packages/session/src/fighter'
import { BONES, FISTS, HEAD, MUSCLES } from '../../src/renderer/src/ui/fighter-geometry'

const NS = 'http://www.w3.org/2000/svg'

export function el(name: string, attrs: Record<string, string | number>, parent: Element): SVGElement {
  const e = document.createElementNS(NS, name)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  parent.append(e)
  return e
}

/** The app's fighter in plain SVG. `best` draws a dashed ghost around what missed days took. Redrawing eases the muscles. */
export function drawFighter(svg: SVGSVGElement, f: FighterState, best?: FighterState): void {
  if (!svg.childElementCount) {
    for (const cls of ['ghost', 'muscle']) {
      const g = el('g', { class: cls }, svg)
      for (const m of MUSCLES) el('ellipse', { cx: m.cx, cy: m.cy, rx: 0, ry: 0, transform: `rotate(${m.rot} ${m.cx} ${m.cy})` }, g)
    }
    const bones = el('g', { class: 'bones' }, svg)
    el('circle', HEAD, bones)
    el('path', { d: BONES }, bones)
    for (const fist of FISTS) el('circle', { ...fist, class: 'fist' }, bones)
  }
  const now = fighterParts(f)
  const was = best ? fighterParts(best) : now
  const size = (g: string, sizes: typeof now): void => svg.querySelectorAll<SVGElement>(`.${g} ellipse`).forEach((e, i) => {
    const m = MUSCLES[i]!
    const k = g === 'ghost' && sizes[m.part] <= now[m.part] + 0.02 ? 0 : sizes[m.part]
    e.style.setProperty('rx', `${m.rx * k}px`)
    e.style.setProperty('ry', `${m.ry * k}px`)
    e.style.opacity = k > 0 ? '1' : '0'
  })
  size('ghost', was)
  size('muscle', now)
}
