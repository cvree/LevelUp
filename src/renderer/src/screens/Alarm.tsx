import { useEffect, useRef, useState } from 'react'
import * as C from '../state/controller'
import { play, startAlarm } from '../state/sound'
import { speak } from '../state/voice'
import { useStore } from '../state/store'
import { useApp } from '../engine/store'
import { engine } from '../engine/engine'
import { Kbd, Shell, useKeys } from '../ui/kit'
import { HoldToStart, exerciseById, setupReady } from '@readyup/exercise'
import { CameraView } from './Camera'

/** The announcing hit has this long before the beeps start. */
const STING_MS = 1300
/** In position this long and the set starts. */
const HOLD_MS = 1000
/** Nobody there: the camera goes off again after this long. */
export const HANDS_FREE_CAMERA_MINUTES = 3

/**
 * Set time. The coach rang: after a game (never mid-match), when the play timer ran out, or on the work loop. The set is the only big thing on screen,
 * the strict alarm keeps going until you start it, and snoozing is small, slow and limited. With hands-free sets on, you
 * see yourself here, and getting into position starts the set.
 */
export function Alarm(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const coach = useStore((s) => s.coach)
  const reduced = useStore((s) => s.reducedMotion)
  useStore((s) => s.challenges) // a challenge can arrive while it rings
  const startRef = useRef<HTMLButtonElement>(null)
  const canTakeBack = coach?.reason === 'match' && coach.mode === 'game'
  const { plan, routine, viewer } = C.owedSet()
  const results = settings.coach.resultReps
  // The end screen wasn't read (hotkey, the game closing, the sound alone): you can own a loss and take the bigger set.
  // Never a self-claimed win: that would shrink the set on your word alone (cv: "self input not allowed").
  const canSay = results.enabled && plan.verdict === null && (coach?.reason === 'match' || coach?.reason === 'game_closed')
  const def = exerciseById(routine.exerciseId)
  const unit = def.copy.unit
  const handsFree = settings.coach.handsFree === true
  const [watching, setWatching] = useState(handsFree)
  useKeys({
    Enter: () => void C.startCoachSet(),
    z: () => { if (coach && coach.snoozesLeft > 0) void C.snoozeAlarm() },
    m: () => { if (canTakeBack) void C.stillInMatch() },
    l: () => { if (canSay) void C.startCoachSet('loss') }
  })
  useEffect(() => {
    startRef.current?.focus()
    if (!settings.coach.sounds) return
    // One hit to say what this is (a loss sounds like one), then the beeps that don't let go.
    const hush = play(plan.verdict === 'loss' ? 'tilt' : 'alarm')
    const stop = startAlarm(settings.sfx.on && settings.sfx.volume > 0 ? STING_MS : 0)
    return () => {
      hush()
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- announced once per alarm
  }, [settings.coach.sounds])

  useEffect(() => {
    if (!watching) return
    engine.setExercise(routine.exerciseId)
    const hold = new HoldToStart(HOLD_MS)
    let done = false
    const id = window.setInterval(() => {
      const s = useApp.getState()
      // In view and in the exercise's own starting position, by the same rules that count reps.
      const inPosition = setupReady(s.setup) && s.snapshot !== null && s.snapshot.phase !== 'waiting'
      if (hold.update(performance.now(), inPosition) !== 0 || done) return
      done = true
      if (useStore.getState().settings.voice) speak('Go.')
      void C.updateSettings({ lastSetupOkAt: C.now() }).then(() => C.startCoachSet())
    }, 100)
    const off = window.setTimeout(() => setWatching(false), HANDS_FREE_CAMERA_MINUTES * 60_000)
    return () => {
      window.clearInterval(id)
      window.clearTimeout(off)
    }
  }, [watching, routine.exerciseId])

  const why = coach?.reason === 'work'
    ? coach.loopMinutes === 60 ? 'An hour at the PC. Get up.' : `${coach.loopMinutes} minutes of work. Get up.`
    : coach?.reason === 'play'
      ? `${coach.playMinutes} minutes of play. Get up.`
    : coach?.reason === 'game_closed'
      ? `${coach.game ?? 'Your game'} closed. Earn the next one.`
      : `Game over${coach && coach.gamesSinceSet > 1 ? ` (${coach.gamesSinceSet} games played)` : ''}. Get up.`
  const verdict = plan.verdict ? VERDICT[plan.verdict] : null
  return (
    <Shell title="Set time">
      <section className={`alarm ${watching ? 'with-cam' : ''} ${reduced ? 'calm' : 'pulse'} ${plan.verdict ?? ''}`} data-verdict={plan.verdict ?? 'none'}>
        <div className="alarm-main">
          <div role="alert" aria-live="assertive" className="alarm-main">
            <p className="eyebrow">{verdict ? verdict.eyebrow : why}</p>
            <h1 className="display alarm-word">{verdict ? verdict.word : 'SET TIME'}<em>.</em></h1>
            <p className="alarm-set" data-testid="alarm-set">
              {routine.reps} {unit}
              {viewer ? <span className="alarm-why" data-testid="alarm-viewer">{viewer} in chat called this one.</span> : verdict ? <span className="alarm-why">{verdict.line}</span> : null}
            </p>
          </div>
          <div className="row">
            <button ref={startRef} className="btn primary big" onClick={() => void C.startCoachSet()} data-testid="alarm-start">Start my set <Kbd>Enter</Kbd></button>
            {coach && coach.snoozesLeft > 0 && (
              <button className="btn ghost small" onClick={() => void C.snoozeAlarm()} data-testid="alarm-snooze">5 more minutes ({coach.snoozesLeft} left) <Kbd>Z</Kbd></button>
            )}
            {canSay && (
              <button className="btn ghost small" onClick={() => void C.startCoachSet('loss')} data-testid="alarm-said-loss">I lost: {results.loss} <Kbd>L</Kbd></button>
            )}
            {canTakeBack && (
              <button className="btn ghost small" onClick={() => void C.stillInMatch()} data-testid="alarm-not-over">Still in a match <Kbd>M</Kbd></button>
            )}
          </div>
          <p className="fine">
            {coach && coach.snoozesLeft === 0 ? 'No snoozes left. ' : ''}{watching ? 'The alarm stops when you get into position.' : 'The alarm stops when you start the set.'}
            {results.enabled && (coach?.reason === 'match' || coach?.reason === 'game_closed') ? ` Losses cost ${results.loss}, wins cost ${results.win}.` : ''}
          </p>
        </div>
        {watching && (
          <div className="alarm-cam" data-testid="alarm-cam">
            <CameraView ghost={routine.exerciseId} bare />
            <PositionLine />
          </div>
        )}
      </section>
    </Shell>
  )
}

/** The one thing to change before the set can start. Big: it's read from the floor. */
function PositionLine(): React.JSX.Element {
  const setup = useApp((s) => s.setup)
  const waiting = useApp((s) => s.snapshot === null || s.snapshot.phase === 'waiting')
  const live = useApp((s) => s.camera.status === 'live' || s.source === 'sim')
  const fix = setup?.find((c) => !c.pass)
  const text = !live ? 'Starting your camera.' : !setup ? 'Get into position. The set starts by itself.' : fix ? fix.hint : waiting ? 'Get into position. The set starts by itself.' : 'Hold it.'
  return <p className="say" role="status" data-testid="alarm-position">{text}</p>
}

/** Loss = more reps (cv): "Tilt turns into gains." Cheeky, never cruel. */
const VERDICT = {
  loss: { eyebrow: 'Defeat. It happens.', word: 'TILT TAX', line: 'Turn the tilt into gains.' },
  win: { eyebrow: 'Victory. GG.', word: 'VICTORY LAP', line: 'Winners pay less. Still pay.' }
} as const
