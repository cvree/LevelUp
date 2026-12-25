import { useEffect, useRef, useState } from 'react'
import { exerciseById } from '@readyup/exercise'
import { PLACEMENT_MATCHES, formatGymRank, gymRank, GEAR_LEVELS, MUSCLE_MEMORY, decayOf, peakOf, fighterState, newParts, progressState, type FighterState, type MuscleGroup } from '@readyup/session'
import * as C from '../state/controller'
import { play } from '../state/sound'
import { useStore } from '../state/store'
import { Fighter } from '../ui/Fighter'
import { LevelUpBurst } from '../ui/LevelUpBurst'
import { RankEmblem, SrBar } from '../ui/RankEmblem'
import { ShareCardSheet } from '../ui/ShareCardSheet'
import { Kbd, ReadyCheck, Shell, useKeys } from '../ui/kit'
import { moveSummary, slotsFor } from './common'

/** The completion moment: brief (≤ 1.1 s), never blocks Enter, with an equally deliberate reduced-motion version. */
export function Ready(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const active = useStore((s) => s.active)
  const reduced = useStore((s) => s.reducedMotion)
  const launchRef = useRef<HTMLButtonElement>(null)
  const game = C.chosenGame(settings)
  const history = useStore((s) => s.history)
  const [sharing, setSharing] = useState(false)
  useKeys({ Enter: () => void C.launch(), Escape: () => C.notNow(), s: () => setSharing(true) })
  useEffect(() => {
    launchRef.current?.focus()
  }, [])
  if (!active) return <Shell title="Ready"><p className="lead">Loading…</p></Shell>
  const unit = exerciseById(active.move.exerciseId).copy.unit
  const day = progressState(history, C.now(), settings.dailyQuota)
  const repsLine = active.move.override ? (active.move.override.choice === 'skip' ? 'set skipped' : 'override') : 'camera-counted'
  return (
    <Shell title="Ready">
      <section className={`ready ${reduced ? 'calm' : 'animate'}`}>
        <ReadyCheck {...slotsFor(settings, active)} lockIn />
        <h1 className="readyword">READY<em>.</em></h1>
        <div className="ready-grid">
        <div>
        <dl className="summary">
          <div><dt>{active.move.override ? 0 : active.move.cameraCounted}</dt><dd>{unit}, {repsLine}</dd></div>
          <div><dt>{day.today.reps}/{day.quota}</dt><dd>reps today</dd></div>
          {day.streak > 0 && <div><dt>{day.streak}</dt><dd>day streak</dd></div>}
        </dl>
        {(active.move.override || active.move.corrections.length > 0) && <p className="fine">{moveSummary(active.move)}</p>}
        <RankGain history={history} sessionId={active.id} quota={settings.dailyQuota} reduced={reduced} />
        </div>
        <GrowthMoment history={history} sessionId={active.id} quota={settings.dailyQuota} reduced={reduced} />
        </div>
        <div className="row">
          <button ref={launchRef} className="btn gold big launch" onClick={() => void C.launch()}>{game ? `Launch ${game.name}` : 'Pick a game to launch'} <Kbd>Enter</Kbd></button>
          <button className="btn ghost" onClick={() => setSharing(true)} data-testid="share-open">Share card <Kbd>S</Kbd></button>
          <button className="btn ghost" onClick={() => C.notNow()}>Not now</button>
        </div>
        <p className="fine">LevelUp opens your game's shortcut. It doesn't block your game any other way.</p>
        <ShareCardSheet open={sharing} onClose={() => setSharing(false)} sessionId={active.id} />
      </section>
    </Shell>
  )
}

/** What this ready check did for your gym rank: the SR, why, and the bar filling from where you were. */
export function RankGain({ history, sessionId, quota, reduced }: { history: ReturnType<typeof useStore.getState>['history']; sessionId: string; quota: number; reduced: boolean }): React.JSX.Element | null {
  const t = C.now()
  const after = gymRank(history, t, quota)
  const before = gymRank(history.filter((r) => r.id !== sessionId), t, quota)
  const ev = after.events.find((e) => e.sessionId === sessionId)
  const shown = useCountUp(ev?.delta ?? 0, reduced)
  // The ticks run exactly as long as the number does. Reduced motion lands on the number, so there's nothing to tick.
  const gained = (ev?.delta ?? 0) > 0 && !reduced
  useEffect(() => (gained ? play('tally') : undefined), [gained])
  if (!ev) return null
  if (ev.kind === 'unranked') return <p className="fine rank-gain-unranked" data-testid="rank-gain">Override: played unranked, so your gym rank stays honest.</p>
  const sign = ev.delta >= 0 ? '+' : '−'
  return (
    <div className={`rank-gain card ${ev.kind}`} data-testid="rank-gain">
      {after.placed ? <RankEmblem tier={after.tier} division={after.division} size={64} /> : <PlacementPips left={after.placementsLeft} />}
      <div className="rank-gain-body">
        <p className="rank-gain-top">
          <b className="sr-gain" data-testid="sr-gain">{sign}{Math.abs(shown)} SR</b>
          <span>{after.placed ? <>Gym <b className={`t-${after.tier}`}>{formatGymRank(after)}</b></> : `Placement ${PLACEMENT_MATCHES - after.placementsLeft} of ${PLACEMENT_MATCHES}`}</span>
        </p>
        {after.placed && <SrBar g={after} from={before.placed ? before.sr : undefined} />}
        <ul className="sr-parts">
          {ev.parts.map((p) => <li key={p.label} className={p.sr < 0 ? 'neg' : ''}>{p.label} <b>{p.sr >= 0 ? '+' : '−'}{Math.abs(p.sr)}</b></li>)}
          {ev.placement && <li className="x2">Placement <b>×2</b></li>}
        </ul>
      </div>
    </div>
  )
}

function PlacementPips({ left }: { left: number }): React.JSX.Element {
  return (
    <div className="placement-pips" aria-label={`${PLACEMENT_MATCHES - left} of ${PLACEMENT_MATCHES} placements played`}>
      <span>?</span>
      <div>{Array.from({ length: PLACEMENT_MATCHES }, (_, i) => <i key={i} className={i < PLACEMENT_MATCHES - left ? 'on' : ''} />)}</div>
    </div>
  )
}

/** Counts up to `to` over ~700 ms with full motion; lands straight on it with reduced motion. */
function useCountUp(to: number, reduced: boolean): number {
  const [v, setV] = useState(reduced ? to : 0)
  useEffect(() => {
    if (reduced) { setV(to); return }
    let raf = 0
    const start = performance.now() + 350
    const step = (now: number): void => {
      const k = Math.max(0, Math.min(1, (now - start) / 700))
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to, reduced])
  return v
}

const WORD: Record<MuscleGroup, string> = { legs: 'Legs', arms: 'Arms', chest: 'Chest', core: 'Core' }

/** What this ready check did for your fighter: muscles grow from the old size into the new one. */
export function GrowthMoment({ history, sessionId, quota, reduced }: { history: ReturnType<typeof useStore.getState>['history']; sessionId: string; quota: number; reduced: boolean }): React.JSX.Element | null {
  const t = C.now()
  const without = history.filter((r) => r.id !== sessionId)
  const pAfter = progressState(history, t, quota)
  const pBefore = progressState(without, t, quota)
  const missed = new Set(pAfter.days.filter((d) => d.missed && !d.frozen).map((d) => d.key))
  const after = fighterState(history, t, missed)
  const before = fighterState(without, t, missed)
  const line = growthLine(before, after)
  const xp = pAfter.xp - pBefore.xp
  const quotaJustMet = pAfter.today.met && !pBefore.today.met
  if (!line && xp <= 0) return null
  const newGear = GEAR_LEVELS.find((g) => pBefore.level < g.level && pAfter.level >= g.level)?.name ?? null
  const leveled = pAfter.level > pBefore.level || newGear !== null
  return (
    <div className="growth">
      {leveled && <LevelUpBurst level={pAfter.level} gear={newGear} reduced={reduced} />}
      <Fighter state={after} from={before} ghost={after.faded ? peakOf(after) : undefined} pulse={gainedGroups(before, after)} size={230} reduced={reduced} alive gearLevel={pAfter.level} />
      {line && <p className="growth-line" data-testid="growth-line">{line}</p>}
      {xp > 0 && <p className="xp-gain" data-testid="xp-gain">+{xp} XP{pAfter.level > pBefore.level ? ` · LV ${pAfter.level}` : ''}</p>}
      {quotaJustMet && <p className="growth-line">Daily quota done{pAfter.streak > 1 ? ` · ${pAfter.streak}-day streak` : ''}</p>}
      {!pAfter.today.met && <p className="fine">{pAfter.today.remaining} more reps today for your quota.</p>}
    </div>
  )
}

function gainedGroups(before: FighterState, after: FighterState): MuscleGroup[] {
  return (Object.keys(WORD) as MuscleGroup[]).filter((g) => after.muscles[g].lifetimeReps > before.muscles[g].lifetimeReps)
}

function growthLine(before: FighterState, after: FighterState): string | null {
  const groups = gainedGroups(before, after)
  if (groups.length === 0) return null
  const fresh = newParts(before, after)
  // The comeback: muscle memory rebuilt it double.
  if (before.faded) {
    const back = fresh.length > 0 ? ` ${fresh.join(' + ')} back.` : ''
    if (!after.faded) return `All the way back.${back} Muscle memory paid off.`
    const left = Math.max(0, ...groups.map((g) => decayOf(after).memoryReps[g]))
    return `Comeback: rebuilding ${MUSCLE_MEMORY === 2 ? 'double' : `${MUSCLE_MEMORY}×`}.${back}${left > 0 ? ` ${left} more reps to your best.` : ''}`
  }
  if (fresh.length > 0) return `New muscle: ${fresh.join(' + ').toLowerCase()}.`
  const up = groups.filter((g) => after.muscles[g].level > before.muscles[g].level)
  if (up.length > 0) return `${up.map((g) => `${WORD[g]} LV ${after.muscles[g].level}`).join(' · ')}. Level up.`
  return `${groups.map((g) => WORD[g]).join(' + ')} getting stronger`
}
