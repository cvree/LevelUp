import { OW_TIERS } from '../../packages/session/src/rank'
import { formatGymRank } from '../../packages/session/src/gym-rank'
import { FIGHTER_PARTS } from '../../packages/session/src/fighter'
import { drawFighter, el } from './fighter'
import { season, seasonLine } from './model'
import { text } from './stage'

const $ = <T extends Element = HTMLElement>(id: string): T => document.getElementById(id) as unknown as T

/** The rank emblem's glyphs, tier by tier (src/renderer/src/ui/RankEmblem.tsx draws the same ones in React). */
const CHEVRON = (k: number): string => `M32 ${62 - k * 12} L50 ${50 - k * 12} L68 ${62 - k * 12}`
const GEM = ['M50 26 L68 46 L50 72 L32 46 Z', 'M32 46 L68 46', 'M41 36 L50 46 L59 36 M50 46 L50 72']
const WINGS = ['M50 70 L50 36 M50 50 L26 40 L32 58 Z M50 50 L74 40 L68 58 Z', 'M38 34 L42 24 L50 30 L58 24 L62 34 Z', 'M50 12 L53 19 L60 19 L54.5 23.5 L56.5 30 L50 26 L43.5 30 L45.5 23.5 L40 19 L47 19 Z']
const glyph = (i: number): string[] => (i <= 2 ? [0, 1, 2].slice(0, i + 1).map(CHEVRON) : (i <= 5 ? GEM : WINGS).slice(0, (i % 3) + 1))

function drawEmblem(svg: SVGSVGElement, tier: number, division: number): void {
  svg.replaceChildren()
  el('path', { class: 'plate', d: 'M50 4 L90 27 L90 73 L50 96 L10 73 L10 27 Z' }, svg)
  for (const d of glyph(tier)) el('path', { class: 'glyph', d }, svg)
  for (let k = 0; k < 5; k++) el('rect', { class: 5 - k >= division ? 'pip on' : 'pip', x: 23 + k * 11.5, y: 103, width: 8, height: 6, rx: 1 }, svg)
}

export function seasons(): void {
  const show = $<HTMLInputElement>('show')
  const miss = $<HTMLInputElement>('miss')
  const update = (): void => {
    const a = show.valueAsNumber
    // Nobody can skip days before they started.
    miss.disabled = a === 0
    const b = a === 0 ? 0 : miss.valueAsNumber
    const s = season(a, b)
    text($('show-n'), a)
    text($('miss-n'), b)
    for (const i of [show, miss]) i.style.setProperty('--at', `${(100 * i.valueAsNumber) / Number(i.max)}%`)
    text($('season-line'), seasonLine(a, b, s))
    drawFighter($<SVGSVGElement>('season-fighter'), s.fighter, s.best)
    const placed = s.rank.placed
    const emblem = $<SVGSVGElement>('emblem')
    emblem.style.setProperty('--tier', placed ? `var(--rank-${s.rank.tier})` : 'var(--mist)')
    drawEmblem(emblem, placed ? OW_TIERS.indexOf(s.rank.tier) : 0, placed ? s.rank.division : 6)
    text($('s-rank'), placed ? formatGymRank(s.rank) : 'Unranked')
    text($('s-level'), s.progress.level)
    text($('s-streak'), s.progress.streak)
    text($('s-parts'), `${s.shown} of ${FIGHTER_PARTS.length}`)
  }
  show.oninput = miss.oninput = update
  // A swipe that starts on a slider and turns out to be a scroll shouldn't leave the days somewhere else.
  for (const i of [show, miss]) {
    let before = i.value
    i.addEventListener('pointerdown', () => { before = i.value })
    i.addEventListener('pointercancel', () => {
      i.value = before
      update()
    })
  }
  update()
}
