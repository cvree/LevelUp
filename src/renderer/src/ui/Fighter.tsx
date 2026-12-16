import { useEffect, useState } from 'react'
import type { FighterState, MuscleGroup } from '@readyup/session'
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

export function Fighter({ state, from, pulse = [], size = 220, reduced = false, className = '' }: {
  state: FighterState
  from?: FighterState
  /** Groups that just gained: they flash once in the hype colour. */
  pulse?: readonly MuscleGroup[]
  size?: number
  reduced?: boolean
  className?: string
}): React.JSX.Element {
  const target = growthOf(state)
  const [shown, setShown] = useState<Growth>(() => (from && !reduced ? growthOf(from) : target))
  const key = JSON.stringify(target)
  useEffect(() => {
    // Next frame, so the browser paints the starting size before transitioning to the new one.
    const id = requestAnimationFrame(() => setShown(JSON.parse(key) as Growth))
    return () => cancelAnimationFrame(id)
  }, [key])

  const avg = (shown.legs + shown.arms + shown.chest + shown.core) / 4
  const bone = 5 + 2.5 * avg
  return (
    <svg className={`fighter ${state.faded ? 'faded' : ''} ${className}`} viewBox="0 0 200 244" width={size * (200 / 244)} height={size}
      role="img" aria-label={fighterLabel(state)}>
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
    </svg>
  )
}
