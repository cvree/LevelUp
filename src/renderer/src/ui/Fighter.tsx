import { useEffect, useState } from 'react'
import type { FighterState, MuscleGroup } from '@readyup/session'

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

interface Muscle { group: MuscleGroup; cx: number; cy: number; rx: [number, number]; ry: [number, number]; rot: number }

// [size at growth 0, size at growth 1]
const MUSCLES: Muscle[] = [
  { group: 'arms', cx: 55, cy: 61, rx: [8, 22], ry: [5, 15], rot: -8 },
  { group: 'arms', cx: 145, cy: 61, rx: [8, 22], ry: [5, 15], rot: 8 },
  { group: 'arms', cx: 43, cy: 44, rx: [4, 9], ry: [7, 14], rot: 6 },
  { group: 'arms', cx: 157, cy: 44, rx: [4, 9], ry: [7, 14], rot: -6 },
  { group: 'chest', cx: 87, cy: 85, rx: [10, 20], ry: [6, 14], rot: 0 },
  { group: 'chest', cx: 113, cy: 85, rx: [10, 20], ry: [6, 14], rot: 0 },
  { group: 'core', cx: 100, cy: 116, rx: [7, 16], ry: [14, 26], rot: 0 },
  { group: 'legs', cx: 83, cy: 166, rx: [6, 16], ry: [16, 28], rot: 6 },
  { group: 'legs', cx: 117, cy: 166, rx: [6, 16], ry: [16, 28], rot: -6 },
  { group: 'legs', cx: 78, cy: 212, rx: [4, 10], ry: [8, 15], rot: 3 },
  { group: 'legs', cx: 122, cy: 212, rx: [4, 10], ry: [8, 15], rot: -3 }
]

const lerp = ([a, b]: [number, number], t: number): number => a + (b - a) * t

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
        <path d="M100 51 V140 M70 70 H130 M70 70 L40 64 L45 26 M130 70 L160 64 L155 26 M100 140 L86 142 L80 190 L76 234 M100 140 L114 142 L120 190 L124 234" />
        <circle cx="45" cy="23" r="5" className="fist" />
        <circle cx="155" cy="23" r="5" className="fist" />
      </g>
    </svg>
  )
}
