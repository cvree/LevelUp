import { useEffect, useState } from 'react'
import { loadCardFonts } from './share-card'

/**
 * The one big moment: a full-screen LEVEL UP when a ready check crosses a level. Street lettering (the "fun" layer),
 * the number in Chakra Petch, neon rays and sparks. About two seconds, never takes focus or blocks Enter
 * (pointer-events: none), and is skipped entirely with reduced motion, where the Ready panel already says the level.
 */
export const SPARKS = Array.from({ length: 28 }, (_, i) => ({ a: (i / 28) * 360 + ((i * 37) % 11), d: 180 + ((i * 53) % 160), s: 4 + (i % 4) * 2, t: (i % 7) * 40 }))

export function LevelUpBurst({ level, gear, reduced, tag = 'Level up', title, rank }: {
  level?: number; gear: string | null; reduced: boolean
  /** The Street word on top ("Level up", "Rank up"). */
  tag?: string
  /** The big line, in Chakra Petch; defaults to "LV n". */
  title?: string
  /** Rank moments use the rank's own colours. */
  rank?: boolean
}): React.JSX.Element | null {
  const [phase, setPhase] = useState<'loading' | 'on' | 'done'>('loading')
  useEffect(() => {
    if (reduced) return
    let live = true
    // Wait for the Street font (at most 400 ms) so the word doesn't swap mid-animation.
    void Promise.race([loadCardFonts(), new Promise((r) => setTimeout(r, 400))]).then(() => { if (live) setPhase('on') })
    const end = setTimeout(() => { if (live) setPhase('done') }, 2600)
    return () => { live = false; clearTimeout(end) }
  }, [reduced])
  if (reduced || phase !== 'on') return null
  return (
    <div className={`lvl-burst ${rank ? 'rank' : ''}`} aria-hidden="true" data-testid={rank ? 'rank-burst' : 'level-burst'}>
      <div className="lvl-rays" />
      <div className="lvl-sparks">
        {SPARKS.map((p, i) => (
          <i key={i} style={{ '--a': `${p.a}deg`, '--d': `${p.d}px`, '--s': `${p.s}px`, animationDelay: `${p.t}ms` } as React.CSSProperties} />
        ))}
      </div>
      <div className="lvl-stack">
        <span className="lvl-tag">{tag}</span>
        <span className="lvl-num">{title ?? `LV ${level ?? 1}`}</span>
        {gear && <span className="lvl-gear">New gear: {gear}</span>}
      </div>
    </div>
  )
}
