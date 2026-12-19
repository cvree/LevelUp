import { useEffect, useState } from 'react'
import { fighterParts, gearFor, type FighterPart, type FighterState, type MuscleGroup } from '@readyup/session'
import { BONES, MUSCLES } from './fighter-geometry'

/**
 * "Your fighter": a glowing stick figure in a double-bicep flex. At level 1 it is bones only. Each body part
 * appears the first time its group earns enough camera-counted reps, then fills out (see FIGHTER_PARTS). With
 * `from`, parts start at the earlier size and grow into the new one once (the growth moment); reduced motion
 * shows the new size straight away.
 */
type Sizes = Record<FighterPart, number>

const GROUP_WORD: Record<MuscleGroup, string> = { legs: 'legs', arms: 'arms', chest: 'chest', core: 'core' }

export function fighterLabel(f: FighterState): string {
  const parts = (Object.keys(GROUP_WORD) as MuscleGroup[]).map((g) => `${GROUP_WORD[g]} level ${f.muscles[g].level}`)
  return `Your fighter, level ${f.level}: ${parts.join(', ')}${f.faded ? '. Gone a little soft from missed days.' : '.'}`
}

const AWAKE_MS = 5000

const FIGHTER_TOTAL = (sizes: Sizes): number => Object.values(sizes).reduce((a, b) => a + b, 0)

export function Fighter({ state, from, ghost, pulse = [], size = 220, reduced = false, className = '', alive = false, gearLevel = 0 }: {
  state: FighterState
  from?: FighterState
  /** Decay: your best, drawn as a dashed outline around the muscle you lost ("the ghost of your gains"). */
  ghost?: FighterState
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
  const target = fighterParts(state)
  const ghostSizes = ghost ? fighterParts(ghost) : null
  // Shrinking from a bigger `from` (missed days): the muscles flash ember once while they deflate.
  const shrinking = !!from && !reduced && FIGHTER_TOTAL(fighterParts(from)) > FIGHTER_TOTAL(target) + 1e-6
  const [shown, setShown] = useState<Sizes>(() => (from && !reduced ? fighterParts(from) : target))
  const key = JSON.stringify(target)
  useEffect(() => {
    // Next frame, so the browser paints the starting size before transitioning to the new one.
    const id = requestAnimationFrame(() => setShown(JSON.parse(key) as Sizes))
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

  const g = state.muscles
  const avg = (g.legs.growth + g.arms.growth + g.chest.growth + g.core.growth) / 4
  const bone = 5 + 2.5 * avg
  return (
    <svg className={`fighter ${state.faded ? 'faded' : ''} ${alive && !reduced ? 'alive' : ''} ${alive && !reduced && !awake ? 'resting' : ''} ${shrinking ? 'shrinking' : ''} ${className}`} viewBox="-20 -24 240 280" width={size * (240 / 280)} height={size}
      role="img" aria-label={fighterLabel(state)} onPointerEnter={alive ? () => setWake((w) => w + 1) : undefined}>
      {gear.has('aura') && (
        <g className="gear-aura" aria-hidden="true">
          <circle cx="100" cy="120" r="108" />
          <circle cx="100" cy="120" r="96" className="inner" />
        </g>
      )}
      {gear.has('halo') && <ellipse className="gear-halo" cx="100" cy="10" rx="24" ry="6" aria-hidden="true" />}
      <g className="fighter-body">
      {ghostSizes && (
        <g className="fighter-ghost" aria-hidden="true" data-testid="fighter-ghost">
          {MUSCLES.map((m, i) => {
            const k = ghostSizes[m.part]
            if (k <= 0 || k <= target[m.part] + 0.02) return null
            return <ellipse key={i} transform={`rotate(${m.rot} ${m.cx} ${m.cy})`} cx={m.cx} cy={m.cy} rx={m.rx * k} ry={m.ry * k} />
          })}
        </g>
      )}
      <g className="fighter-muscles">
        {MUSCLES.map((m, i) => {
          const k = shown[m.part]
          return (
            <g key={i} transform={`rotate(${m.rot} ${m.cx} ${m.cy})`} data-part={m.part} data-on={k > 0}>
              <ellipse className={pulse.includes(m.group) && k > 0 ? 'pulse' : undefined} cx={m.cx} cy={m.cy}
                style={{ rx: m.rx * k, ry: m.ry * k, opacity: k > 0 ? 0.55 + 0.4 * k : 0 }} />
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
