import { OW_TIERS, TIER_NAME, type GymRank, type OwTier } from '@readyup/session'

/**
 * The gym rank emblem: a slanted neon hexagon in the tier's metal, a glyph that grows with the tier (chevrons, then a
 * gem, then wings and a crown), and five division pips underneath. Pure SVG, no animation of its own, so it reads the
 * same with reduced motion.
 */
export function RankEmblem({ tier, division, size = 72, label = true }: { tier: OwTier; division: number; size?: number; label?: boolean }): React.JSX.Element {
  const i = OW_TIERS.indexOf(tier)
  return (
    <svg className={`emblem t-${tier}`} width={size} height={size * 1.12} viewBox="0 0 100 112" role={label ? 'img' : undefined}
      aria-label={label ? `${TIER_NAME[tier]} ${division}` : undefined} aria-hidden={label ? undefined : true} data-testid={`emblem-${tier}-${division}`}>
      <g transform="skewX(-3)">
        <path className="emblem-plate" d="M50 4 L90 27 L90 73 L50 96 L10 73 L10 27 Z" />
        <path className="emblem-rim" d="M50 12 L83 31 L83 69 L50 88 L17 69 L17 31 Z" />
        <Glyph i={i} />
      </g>
      {[5, 4, 3, 2, 1].map((d, k) => (
        <rect key={d} className={`emblem-pip ${d >= division ? 'on' : ''}`} x={23 + k * 11.5} y={103} width={8} height={6} rx={1} />
      ))}
    </svg>
  )
}

function Glyph({ i }: { i: number }): React.JSX.Element {
  // Bronze, Silver, Gold: one, two, three chevrons.
  if (i <= 2) {
    return <g className="emblem-glyph">{Array.from({ length: i + 1 }, (_, k) => <path key={k} d={`M32 ${62 - k * 12} L50 ${50 - k * 12} L68 ${62 - k * 12}`} />)}</g>
  }
  // Platinum, Emerald, Diamond: a gem that gains facets.
  if (i <= 5) {
    return (
      <g className="emblem-glyph">
        <path d="M50 26 L68 46 L50 72 L32 46 Z" />
        {i >= 4 && <path d="M32 46 L68 46" />}
        {i >= 5 && <path d="M41 36 L50 46 L59 36 M50 46 L50 72" />}
      </g>
    )
  }
  // Master, Grandmaster, Champion: wings, then a crown, then a star on top.
  return (
    <g className="emblem-glyph">
      <path d="M50 70 L50 36 M50 50 L26 40 L32 58 Z M50 50 L74 40 L68 58 Z" />
      {i >= 7 && <path d="M38 34 L42 24 L50 30 L58 24 L62 34 Z" />}
      {i >= 8 && <path className="fill" d="M50 12 L53 19 L60 19 L54.5 23.5 L56.5 30 L50 26 L43.5 30 L45.5 23.5 L40 19 L47 19 Z" />}
    </g>
  )
}

/** SR into this division as a bar, with the old position ghosted when it moved. */
export function SrBar({ g, from }: { g: GymRank; from?: number }): React.JSX.Element {
  const pct = g.toNext === 0 ? 100 : g.intoDivision
  const fromPct = from === undefined ? null : Math.max(0, Math.min(100, from - (g.sr - g.intoDivision)))
  return (
    <div className={`sr-bar t-${g.tier}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${g.intoDivision} of 100 SR in this division`}>
      {fromPct !== null && fromPct < pct && <i className="sr-from" style={{ width: `${fromPct}%` }} />}
      <i className="sr-fill" style={{ width: `${pct}%`, '--from': `${fromPct ?? pct}%` } as React.CSSProperties} />
    </div>
  )
}
