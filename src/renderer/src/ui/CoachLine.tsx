import { useEffect, useState } from 'react'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { exerciseById } from '@readyup/exercise'

/** One quiet line on Home: what the set coach is waiting for. */
export function CoachLine(): React.JSX.Element | null {
  const coach = useStore((s) => s.coach)
  const settings = useStore((s) => s.settings)
  const [, setTick] = useState(0)
  const counting = coach?.ringsAt != null
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), counting ? 1000 : 30_000)
    return () => clearInterval(id)
  }, [counting])
  if (!coach || coach.mode === 'off') return null
  if (coach.ringsAt !== null) {
    const secs = Math.max(0, Math.ceil((coach.ringsAt - C.now()) / 1000))
    const plan = C.coachSetFor(settings, coach)
    const what = plan.verdict ? `${plan.verdict === 'loss' ? 'Defeat' : 'Victory'} · ${plan.reps} ${exerciseById(settings.routine.exerciseId).copy.unit}` : 'GG · your set'
    return <p className="coach-line" data-testid="coach-line" role="status">{what} opens in <b>{secs} s</b></p>
  }
  if (coach.mode === 'game') {
    const left = Math.max(1, (coach.ringOn === 'loss' ? 3 : coach.everyGames) - coach.gamesSinceSet)
    const when = coach.ringOn === 'time'
      ? coach.playLeft ? <>in <b>{coach.playLeft} min</b> of play</> : 'at the end of this match'
      : coach.ringOn === 'loss'
      ? `after a loss${left <= 2 ? ` (or ${left === 1 ? 'after this game' : 'in 2 games'})` : ''}`
      : left === 1 ? (coach.everyGames === 1 ? 'after this game' : 'after this one') : `in ${left} games`
    return (
      <p className="coach-line" data-testid="coach-line">
        Playing <b>{coach.game}</b>{coach.phase === 'ingame' ? ' · in a match' : ''} · set {when}
        {coach.screenBlind ? <> · <b>LevelUp can't see the game.</b> Set its Display Mode to Borderless Windowed, or press Ctrl+Alt+M when a match ends.</> : coach.playLeft ? '' : coach.matchData === 'hotkey' ? ' · press Ctrl+Alt+M when a match ends' : coach.matchData === 'screen' ? ' · watching for the end screen' : ''}
      </p>
    )
  }
  if (coach.reason) return <p className="coach-line" data-testid="coach-line">A set is waiting{coach.snoozedUntil ? ' · snoozed' : ''}.</p>
  if (coach.nextWorkAt === null) return <p className="coach-line" data-testid="coach-line">No alarms until you open a game.</p>
  const mins = Math.max(0, Math.ceil((coach.nextWorkAt - C.now()) / 60_000))
  return <p className="coach-line" data-testid="coach-line">Work loop · next set in <b>{mins} min</b></p>
}
