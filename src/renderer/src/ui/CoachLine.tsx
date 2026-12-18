import { useEffect, useState } from 'react'
import * as C from '../state/controller'
import { useStore } from '../state/store'

/** One quiet line on Home: what the set coach is waiting for. */
export function CoachLine(): React.JSX.Element | null {
  const coach = useStore((s) => s.coach)
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 30_000)
    return () => clearInterval(id)
  }, [])
  if (!coach || coach.mode === 'off') return null
  if (coach.mode === 'game') {
    const left = Math.max(1, coach.everyGames - coach.gamesSinceSet)
    const when = left === 1 ? (coach.everyGames === 1 ? 'after this game' : 'after this one') : `in ${left} games`
    return (
      <p className="coach-line" data-testid="coach-line">
        Playing <b>{coach.game}</b>{coach.phase === 'ingame' ? ' · in a match' : ''} · set {when}
        {coach.matchData === 'hotkey' ? ' · press Ctrl+Alt+M when a match ends' : ''}
      </p>
    )
  }
  if (coach.reason) return <p className="coach-line" data-testid="coach-line">A set is waiting{coach.snoozedUntil ? ' · snoozed' : ''}.</p>
  if (coach.nextWorkAt === null) return null
  const mins = Math.max(0, Math.ceil((coach.nextWorkAt - C.now()) / 60_000))
  return <p className="coach-line" data-testid="coach-line">Work loop · next set in <b>{mins} min</b></p>
}
