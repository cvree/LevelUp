import { useEffect, useRef } from 'react'
import * as C from '../state/controller'
import { startAlarm } from '../state/sound'
import { useStore } from '../state/store'
import { Kbd, Shell, useKeys } from '../ui/kit'
import { exerciseById } from '@readyup/exercise'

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
  const plan = C.coachSetFor(settings, coach)
  const results = settings.coach.resultReps
  // The end screen wasn't read (hotkey, the game closing, the sound alone): you can say how it went yourself.
  const canSay = results.enabled && plan.verdict === null && (coach?.reason === 'match' || coach?.reason === 'game_closed')
  const unit = exerciseById(settings.routine.exerciseId).copy.unit
  useKeys({
    Enter: () => void C.startCoachSet(),
    z: () => { if (coach && coach.snoozesLeft > 0) void C.snoozeAlarm() },
    m: () => { if (canTakeBack) void C.stillInMatch() },
    l: () => { if (canSay) void C.startCoachSet('loss') },
    w: () => { if (canSay) void C.startCoachSet('win') }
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
  const verdict = plan.verdict ? VERDICT[plan.verdict] : null
  return (
    <Shell title="Set time">
      <section className={`alarm ${reduced ? 'calm' : 'pulse'} ${plan.verdict ?? ''}`} role="alert" aria-live="assertive" data-verdict={plan.verdict ?? 'none'}>
        <p className="eyebrow">{verdict ? verdict.eyebrow : why}</p>
        <h1 className="display alarm-word">{verdict ? verdict.word : 'SET TIME'}<em>.</em></h1>
        <p className="alarm-set" data-testid="alarm-set">{plan.reps} {unit}{verdict ? <span className="alarm-why">{verdict.line}</span> : null}</p>
        <div className="row">
          <button ref={startRef} className="btn primary big" onClick={() => void C.startCoachSet()} data-testid="alarm-start">Start my set <Kbd>Enter</Kbd></button>
          {coach && coach.snoozesLeft > 0 && (
            <button className="btn ghost small" onClick={() => void C.snoozeAlarm()} data-testid="alarm-snooze">5 more minutes ({coach.snoozesLeft} left) <Kbd>Z</Kbd></button>
          )}
          {canSay && (
            <>
              <button className="btn ghost small" onClick={() => void C.startCoachSet('loss')} data-testid="alarm-said-loss">I lost: {results.loss} <Kbd>L</Kbd></button>
              <button className="btn ghost small" onClick={() => void C.startCoachSet('win')} data-testid="alarm-said-win">I won: {results.win} <Kbd>W</Kbd></button>
            </>
          )}
          {canTakeBack && (
            <button className="btn ghost small" onClick={() => void C.stillInMatch()} data-testid="alarm-not-over">Still in a match <Kbd>M</Kbd></button>
          )}
        </div>
        <p className="fine">
          {coach && coach.snoozesLeft === 0 ? 'No snoozes left. The alarm stops when you start the set.' : 'The alarm stops when you start the set.'}
          {results.enabled && (coach?.reason === 'match' || coach?.reason === 'game_closed') ? ` Losses cost ${results.loss}, wins cost ${results.win}.` : ''}
        </p>
      </section>
    </Shell>
  )
}

/** Loss = more reps (cv): "Tilt turns into gains." Cheeky, never cruel. */
const VERDICT = {
  loss: { eyebrow: 'Defeat. It happens.', word: 'TILT TAX', line: 'Turn the tilt into gains.' },
  win: { eyebrow: 'Victory. GG.', word: 'VICTORY LAP', line: 'Winners pay less. Still pay.' }
} as const
