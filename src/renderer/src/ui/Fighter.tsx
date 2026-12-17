import { useEffect, useState } from 'react'
import { gearFor, type FighterState, type MuscleGroup } from '@readyup/session'
import { BONES, MUSCLES, lerp } from './fighter-geometry'

/**
 * "Your fighter": a glowing stick figure in a double-bicep flex. Bones use the accent; muscles glow in the hype
 * colour and grow with each group's growth (0–1). With `from`, muscles start at the earlier size and grow into
 * the new one once (the growth moment); reduced motion shows the new size straight away.
 */
type Growth = Record<MuscleGroup, number>

const growthOf = (f: FighterState): Growth => ({
  legs: f.muscles.legs.growth, arms: f.muscles.arms.growth, chest: f.muscles.chest.growth, core: f.muscles.core.growth
})

const GROUP_WORD: Record<MuscleGroup, string> = { legs: 'legs', arms: 'arms', chest: 'chest', core: 'core' }

export function fighterLabel(f: FighterState): string {
  const parts = (Object.keys(GROUP_WORD) as MuscleGroup[]).map((g) => `${GROUP_WORD[g]} level ${f.muscles[g].level}`)
  return `Your fighter, level ${f.level}: ${parts.join(', ')}${f.faded ? '. Gone a little soft from missed days.' : '.'}`
}

const AWAKE_MS = 5000

export function Fighter({ state, from, pulse = [], size = 220, reduced = false, className = '', alive = false, gearLevel = 0 }: {
  state: FighterState
  from?: FighterState
  /** Groups that just gained: they flash once in the hype colour. */
  pulse?: readonly MuscleGroup[]
  size?: number
  reduced?: boolean
  className?: string
  /** Idle life: breathes and flexes for a few seconds on arrival and when pointed at, then rests so an idle
   *  LevelUp costs no CPU (off with reduced motion). */
  alive?: boolean
  /** Player level (LV from XP): decides the gear the fighter wears. */
  gearLevel?: number
}): React.JSX.Element {
  const gear = new Set(gearFor(gearLevel))
  const target = growthOf(state)
  const [shown, setShown] = useState<Growth>(() => (from && !reduced ? growthOf(from) : target))
  const key = JSON.stringify(target)
  useEffect(() => {
    // Next frame, so the browser paints the starting size before transitioning to the new one.
    const id = requestAnimationFrame(() => setShown(JSON.parse(key) as Growth))
    return () => cancelAnimationFrame(id)
  }, [key])

  // Awake for AWAKE_MS after mount or a hover, then the animations pause (docs/TASTE.md: featherweight idle).
  const [wake, setWake] = useState(0)
  const [awake, setAwake] = useState(true)
  useEffect(() => {
    if (!alive || reduced) return
    setAwake(true)
    const id = window.setTimeout(() => setAwake(false), AWAKE_MS)
    return () => window.clearTimeout(id)
  }, [alive, reduced, wake])

  const avg = (shown.legs + shown.arms + shown.chest + shown.core) / 4
  const bone = 5 + 2.5 * avg
  return (
    <svg className={`fighter ${state.faded ? 'faded' : ''} ${alive && !reduced ? 'alive' : ''} ${alive && !reduced && !awake ? 'resting' : ''} ${className}`} viewBox="-20 -24 240 280" width={size * (240 / 280)} height={size}
      role="img" aria-label={fighterLabel(state)} onPointerEnter={alive ? () => setWake((w) => w + 1) : undefined}>
      {gear.has('aura') && (
        <g className="gear-aura" aria-hidden="true">
          <circle cx="100" cy="120" r="108" />
          <circle cx="100" cy="120" r="96" className="inner" />
        </g>
      )}
      {gear.has('halo') && <ellipse className="gear-halo" cx="100" cy="10" rx="24" ry="6" aria-hidden="true" />}
      <g className="fighter-body">
      <g className="fighter-muscles">
        {MUSCLES.map((m, i) => {
          const g = shown[m.group]
          return (
            <g key={i} transform={`rotate(${m.rot} ${m.cx} ${m.cy})`}>
              <ellipse className={pulse.includes(m.group) ? 'pulse' : undefined} cx={m.cx} cy={m.cy}
                style={{ rx: lerp(m.rx, g), ry: lerp(m.ry, g), opacity: 0.3 + 0.6 * g }} />
            </g>
          )
        })}
      </g>
      <g className="fighter-bones" strokeWidth={bone}>
        <circle cx="100" cy="36" r="15" />
        <path d={BONES} />
        <circle cx="45" cy="23" r="5" className="fist" />
        <circle cx="155" cy="23" r="5" className="fist" />
      </g>
      {gear.has('headband') && (
        <g className="gear-headband" aria-hidden="true">
          <path d="M85 31 Q100 25 115 31" />
          <path d="M115 31 L128 26 M115 31 L126 37" className="tails" />
        </g>
      )}
      {gear.has('wraps') && (
        <g className="gear-wraps" aria-hidden="true">
          <path d="M40 30 L50 30 M41 34 L49 34 M150 30 L160 30 M151 34 L159 34" />
        </g>
      )}
      {gear.has('sparks') && (
        <g className="gear-sparks" aria-hidden="true">
          <path d="M33 14 L39 20 L34 21 L41 28" />
          <path d="M167 14 L161 20 L166 21 L159 28" />
          <path d="M45 4 L46 12 M155 4 L154 12" />
        </g>
      )}
      </g>
    </svg>
  )
}
