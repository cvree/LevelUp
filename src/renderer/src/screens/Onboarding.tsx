import { useEffect, useState, type ReactNode } from 'react'
import { EXERCISE_LIST, exerciseById } from '@readyup/exercise'
import { KNOWN_GAMES, gameKeyFor } from '@readyup/session'
import { GAME_PRESETS } from '@shared/game-presets'
import type { Settings } from '@shared/ipc'
import { useApp } from '../engine/store'
import { startAlarm } from '../state/sound'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { DemoClip } from '../ui/demo/DemoClip'
import type { ClipId } from '../ui/demo/clips'
import { Beta, Kbd, Stepper, useKeys } from '../ui/kit'
import { GamesEditor } from './Games'
import { PhoneHelp } from './PhoneCamera'

const STEPS = ['Hello', 'Your move', 'Your game', 'Set time', 'Out of sight', 'First set'] as const
const CLIPS: readonly ClipId[] = ['loop', 'move', 'game', 'when', 'hidden', 'camera']

interface Choice {
  key: string
  title: ReactNode
  note?: string
  on: boolean
  pick: () => void
}

/**
 * First run: six steps, each with one short looping demo, one plain instruction and one choice. Everything has a good
 * default, so Enter alone gets you through; number keys pick. It ends in a real 5-rep set. Settings can play it again.
 */
export function Onboarding(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const reduced = useStore((s) => s.reducedMotion)
  const phoneConnected = useApp((s) => s.phoneConnected)
  const [step, setStep] = useState(0)
  const [phone, setPhone] = useState(false)
  const r = settings.routine
  const coach = settings.coach
  const unit = exerciseById(r.exerciseId).copy.unit
  const game = C.chosenGame(settings)
  const lastStep = step === STEPS.length - 1
  const next = (): void => (lastStep ? void C.startFirstSet() : setStep(step + 1))
  const firstSet = `${C.FIRST_SET_REPS} ${unit}`

  const setRoutine = (patch: Partial<typeof r>): void => void C.updateSettings({ routine: { ...r, ...patch } })
  const setCoach = (patch: Partial<Settings['coach']>): void => void C.updateSettings({ coach: { ...coach, enabled: true, ...patch } })
  const rings = (ringOn: typeof coach.ringOn, everyGames: number = coach.everyGames): boolean => coach.enabled && coach.ringOn === ringOn && coach.everyGames === everyGames

  const games: Choice[] = [
    ...settings.games.map((g) => ({ key: g.id, title: g.name, on: game?.id === g.id, pick: () => setRoutine({ gameId: g.id }) })),
    // The usual games in one click, unless they're already in the list.
    ...GAME_PRESETS.filter((p) => !settings.games.some((g) => gameKeyFor(g) === gameKeyFor(p))).map((p) => ({
      key: p.key, title: p.name, note: `Opens with ${p.via}`, on: false,
      pick: () => {
        const id = crypto.randomUUID()
        void C.updateSettings({ games: [...settings.games, { id, name: p.name, kind: 'url', target: p.target }], routine: { ...r, gameId: id } })
      }
    }))
  ]
  const choices: Choice[] = step === 1
    ? EXERCISE_LIST.map((e) => ({ key: e.id, title: <>{e.name}{e.beta && <> <Beta /></>}</>, on: r.exerciseId === e.id, pick: () => setRoutine({ exerciseId: e.id }) }))
    : step === 2 ? games
      : step === 3 ? [
          { key: 'every', title: 'After every match', on: rings('games', 1), pick: () => setCoach({ ringOn: 'games', everyGames: 1 }) },
          { key: 'other', title: 'After every other match', on: rings('games', 2), pick: () => setCoach({ ringOn: 'games', everyGames: 2 }) },
          { key: 'loss', title: 'After a loss', note: 'Wins are free, up to two in a row', on: rings('loss'), pick: () => setCoach({ ringOn: 'loss' }) },
          { key: 'time', title: 'On a timer', note: 'Waits for your match to end', on: rings('time'), pick: () => setCoach({ ringOn: 'time' }) }
        ]
        : step === 4 ? [
            { key: 'auto', title: 'Start with my PC', note: 'Hidden. Nothing opens', on: settings.autoStart, pick: () => void C.updateSettings({ autoStart: true }) }
          ]
          : step === 5 ? [
              { key: 'webcam', title: 'My webcam', note: 'If it can see your whole body', on: !settings.phoneCamera.enabled, pick: () => void C.updateSettings({ phoneCamera: { ...settings.phoneCamera, enabled: false } }) },
              { key: 'phone', title: 'My phone', note: phoneConnected ? 'Connected' : 'Scan a code, no app', on: settings.phoneCamera.enabled, pick: () => setPhone(true) }
            ] : []

  useKeys({
    Enter: next,
    ...Object.fromEntries(choices.slice(0, 9).map((c, i) => [String(i + 1), c.pick]))
  })
  useEffect(() => {
    document.title = `${STEPS[step]} · LevelUp`
    document.getElementById('onb-primary')?.focus()
  }, [step])

  const cards = (legend: string): React.JSX.Element => (
    <fieldset className="onb-choices">
      <legend className="sr-only">{legend}</legend>
      {choices.map((c, i) => (
        <label key={c.key} className={`onb-choice ${c.on ? 'on' : ''}`}>
          {/* The phone card opens its QR code again when it's already picked, so it listens for clicks too. */}
          <input type="radio" name={`onb-${step}`} checked={c.on} onChange={c.pick} onClick={c.key === 'phone' && c.on ? c.pick : undefined} />
          <span><strong>{c.title}</strong>{c.note && <small>{c.note}</small>}</span>
          {i < 9 && <Kbd>{i + 1}</Kbd>}
        </label>
      ))}
    </fieldset>
  )

  const DEMO_LABEL: readonly string[] = [
    'A match ends, you do a quick set the camera counts, and your fighter grows.',
    `Two full ${unit} count. One that stops halfway doesn't.`,
    'With no game open LevelUp is silent. When a game opens, it starts watching.',
    'When the alarm rings, with the choice you made.',
    "The PC starts and nothing opens. LevelUp waits as an icon by the clock, and a click opens it.",
    'The camera stands at your side, 2 to 3 metres away, and sees your whole body.'
  ]

  return (
    <div className="onboarding">
      <header className="onb-top">
        <span className="wordmark static">LEVEL<span>UP</span></span>
        <ol className="onb-steps" aria-label="Setup steps">
          {STEPS.map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>{s}</li>)}
        </ol>
        <button className="btn ghost small" onClick={() => void C.finishOnboarding()}>Skip setup</button>
      </header>
      <main className="onb-body">
        <DemoClip key={step} id={CLIPS[step]!} reduced={reduced} label={DEMO_LABEL[step]!}
          choices={{ exerciseId: r.exerciseId, game: game?.name ?? null, when: { ringOn: coach.ringOn, everyGames: coach.everyGames, playMinutes: coach.playMinutes } }} />
        <section className="onb-card" key={`card-${step}`}>
          {step === 0 && (
            <>
              <h1 className="display">Match ends.<br /><em>You move.</em></h1>
              <p className="lead">A short set between games. Your camera counts every rep, and your fighter grows with you.</p>
              <p className="fine">Setup takes about a minute. Everything stays on this PC: no account, and your video never leaves it.</p>
            </>
          )}
          {step === 1 && (
            <>
              <h1 className="h1">Pick your move.</h1>
              <p className="lead">Only full reps count. You can switch any time.</p>
              {cards('Exercise')}
              <Stepper label="Reps in a set" value={r.reps} min={1} max={100} unit={unit} onChange={(v) => setRoutine({ reps: v })} />
              {coach.resultReps.enabled && <p className="fine">After a match the result sets it: {coach.resultReps.win} for a win, {coach.resultReps.loss} for a loss.</p>}
            </>
          )}
          {step === 2 && (
            <>
              <h1 className="h1">What do you play?</h1>
              <p className="lead">Alarms only run while a game is open. Pick the one your Launch button opens.</p>
              {cards('Game')}
              <details className="onb-more">
                <summary>Something else</summary>
                <GamesEditor />
              </details>
              <p className="fine">LevelUp notices {listOf(KNOWN_GAMES.map((g) => g.name))}. {game && gameKeyFor(game) === null ? `It can open ${game.name}, but it can't tell when it's running yet, so no alarm will ring for it.` : 'It can open other games, but no alarm rings for them yet.'}</p>
            </>
          )}
          {step === 3 && (
            <>
              <h1 className="h1">When is set time?</h1>
              <p className="lead">Never in the middle of a match.</p>
              {cards('When the alarm rings')}
              {rings('time') && <Stepper label="Play time before a set" value={coach.playMinutes} min={15} max={180} step={5} unit="min" onChange={(v) => setCoach({ playMinutes: v })} />}
              <label className="check"><input type="checkbox" checked={coach.ringWithoutGame} onChange={(e) => setCoach({ ringWithoutGame: e.target.checked })} /> Ring when no game is open too, every {coach.workMinutes} minutes</label>
              <div className="row tight"><button className="btn small" onClick={() => { const stop = startAlarm(); window.setTimeout(stop, 1500) }}>Hear the alarm</button></div>
            </>
          )}
          {step === 4 && (
            <>
              <h1 className="h1">Now forget about it.</h1>
              <p className="lead">LevelUp waits by the clock until it's set time. Can't see the icon? Click the small arrow next to the clock.</p>
              {cards('Starting LevelUp')}
              <p className="fine">Closing the window keeps it there. To really quit, right-click the icon, choose Quit and hold <span className="mono">Q</span>. It takes a moment on purpose.</p>
              {/* Kept out of the way on purpose (cv, 2026-12-24): most people want the first one. Already picked, it stays in view. */}
              <details className="onb-more quiet-choice" open={!settings.autoStart || undefined}>
                <summary>Other ways to start</summary>
                <label className="check"><input type="radio" name="onb-4" checked={!settings.autoStart} onChange={() => void C.updateSettings({ autoStart: false })} data-testid="only-when-opened" /> Only when I open it. No alarms until you do.</label>
              </details>
            </>
          )}
          {step === 5 && (
            <>
              <h1 className="h1">Try it now: <em>{firstSet}.</em></h1>
              <p className="lead">Stand the camera at your side, low, and step back until all of you is in the picture.</p>
              {cards('Camera')}
              <p className="fine" data-testid="safety-note">Clear some floor first. Stop if something hurts or you feel dizzy, and if you have an injury or a health condition, ask a doctor before you start.</p>
              <p className="fine">Windows may ask to use the camera. Pictures are read on this PC and dropped right away.</p>
            </>
          )}
        </section>
      </main>
      <footer className="onb-foot">
        {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}>Back</button>}
        {lastStep && <button className="btn" onClick={() => void C.finishOnboarding()}>Not now</button>}
        <button id="onb-primary" className="btn primary big" onClick={next}>{step === 0 ? 'Get started' : lastStep ? `Do ${firstSet}` : 'Continue'} <Kbd>Enter</Kbd></button>
      </footer>
      <PhoneHelp open={phone} onClose={() => { setPhone(false); document.getElementById('onb-primary')?.focus() }} />
    </div>
  )
}

function listOf(names: readonly string[]): string {
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
