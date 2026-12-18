import { useEffect, useRef } from 'react'
import * as C from '../state/controller'
import { startAlarm } from '../state/sound'
import { useStore } from '../state/store'
import { Kbd, Shell, useKeys } from '../ui/kit'
import { routineMove } from './common'

/**
 * Set time. The coach rang: after a game (never mid-match) or on the work loop. The set is the only big thing on screen,
 * the strict alarm keeps going until you start it, and snoozing is small, slow and limited.
 */
export function Alarm(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const coach = useStore((s) => s.coach)
  const reduced = useStore((s) => s.reducedMotion)
  const startRef = useRef<HTMLButtonElement>(null)
  const canTakeBack = coach?.reason === 'match' && coach.mode === 'game'
  useKeys({
    Enter: () => void C.startCoachSet(),
    z: () => { if (coach && coach.snoozesLeft > 0) void C.snoozeAlarm() },
    m: () => { if (canTakeBack) void C.stillInMatch() }
  })
  useEffect(() => {
    startRef.current?.focus()
    const stop = settings.coach.sounds ? startAlarm() : null
    return () => stop?.()
  }, [settings.coach.sounds])
  const why = coach?.reason === 'work'
    ? `${settings.coach.workMinutes} minutes of work. Get up.`
    : coach?.reason === 'game_closed'
      ? `${coach.game ?? 'Your game'} closed. Earn the next one.`
      : `Game over${coach?.everyGames && coach.everyGames > 1 ? ` (${coach.everyGames} games played)` : ''}. Get up.`
  return (
    <Shell title="Set time">
      <section className={`alarm ${reduced ? 'calm' : 'pulse'}`} role="alert" aria-live="assertive">
        <p className="eyebrow">{why}</p>
        <h1 className="display alarm-word">SET TIME<em>.</em></h1>
        <p className="alarm-set">{routineMove(settings)}</p>
        <div className="row">
          <button ref={startRef} className="btn primary big" onClick={() => void C.startCoachSet()} data-testid="alarm-start">Start my set <Kbd>Enter</Kbd></button>
          {coach && coach.snoozesLeft > 0 && (
            <button className="btn ghost small" onClick={() => void C.snoozeAlarm()} data-testid="alarm-snooze">5 more minutes ({coach.snoozesLeft} left) <Kbd>Z</Kbd></button>
          )}
          {canTakeBack && (
            <button className="btn ghost small" onClick={() => void C.stillInMatch()} data-testid="alarm-not-over">Still in a match <Kbd>M</Kbd></button>
          )}
        </div>
        <p className="fine">{coach && coach.snoozesLeft === 0 ? 'No snoozes left. The alarm stops when you start the set.' : 'The alarm stops when you start the set.'}</p>
      </section>
    </Shell>
  )
}
