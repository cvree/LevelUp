import { useEffect, useState } from 'react'
import { elapsedMs, fighterState, formatClock, progressState, remainingMs, weekTotals } from '@readyup/session'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Fighter } from '../ui/Fighter'
import { ShareCardSheet } from '../ui/ShareCardSheet'
import { QuotaRow, XpBar } from '../ui/Progress'
import { Kbd, ReadyCheck, Shell, useKeys } from '../ui/kit'
import { partOfDay, routineMove, slotsFor } from './common'

export function Lobby(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const active = useStore((s) => s.active)
  const recovered = useStore((s) => s.recovered)
  const history = useStore((s) => s.history)
  const [task, setTask] = useState('')
  const [sharing, setSharing] = useState(false)
  const t = C.now()
  const week = weekTotals(history, t)
  const progress = progressState(history, t, settings.dailyQuota)
  const fighter = fighterState(history, t, new Set(progress.days.filter((d) => d.missed && !d.frozen).map((d) => d.key)))
  const reduced = useStore((s) => s.reducedMotion)
  const game = C.chosenGame(settings)
  const isReady = active?.phase === 'ready'
  const inProgress = active && !isReady
  const flex = useStore((s) => s.flex)
  const fs = settings.flexCheck.enabled && flex?.available ? C.flexNow(t, settings.flexCheck.salt, flex.taken).phase : null
  const flexOpen = fs === 'open' || fs === 'late' ? fs : null

  useKeys({
    Enter: () => (isReady ? void C.launch() : inProgress ? C.continueActive() : void C.startFocus(task)),
    h: () => C.go('history'),
    e: () => C.go('settings')
  }, ['Enter'])

  useEffect(() => {
    if (!inProgress && !isReady) document.getElementById('task')?.focus()
  }, [inProgress, isReady])

  const slots = slotsFor(settings, active, t)
  return (
    <Shell title="Home">
      <div className="lobby-grid">
      <section className="lobby">
        {flexOpen && <FlexBanner phase={flexOpen} />}
        <p className="eyebrow">{partOfDay(t)}</p>

        {isReady && (
          <>
            <h1 className="display">Ready.</h1>
            <ReadyCheck {...slots} />
            <div className="row">
              <button className="btn gold big" onClick={() => void C.launch()}>{game ? `Launch ${game.name}` : 'Add a game'} <Kbd>Enter</Kbd></button>
              <button className="btn" onClick={() => void C.discardActive()}>Start a new ready check</button>
            </div>
          </>
        )}

        {inProgress && active && (
          <>
            <h1 className="display">Pick up where you left off.</h1>
            <ReadyCheck {...slots} />
            <div className="card resume" role="region" aria-label="Session in progress">
              {active.phase === 'focus' ? (
                <p><strong>{formatClock(remainingMs(active.focus, t))}</strong> left on {active.task ? <em>{active.task}</em> : 'your focus session'}. {formatClock(elapsedMs(active.focus, t))} measured so far.{recovered && active.focus.pauses.at(-1)?.reason === 'crash' ? ' LevelUp closed unexpectedly, so only time up to its last save was counted.' : ''}</p>
              ) : (
                <p>Your focus is done{active.task ? <> for <em>{active.task}</em></> : ''}. Next: {active.phase === 'review' ? 'a quick question' : active.phase === 'move' ? 'move' : 'play'}.</p>
              )}
              <div className="row">
                <button className="btn primary big" onClick={() => C.continueActive()}>{active.phase === 'focus' ? 'Resume focus' : 'Continue'} <Kbd>Enter</Kbd></button>
                <button className="btn" onClick={() => void C.discardActive()}>Discard</button>
              </div>
            </div>
          </>
        )}

        {!active && (
          <>
            <h1 className="display">Next up: focus.</h1>
            <QuotaRow p={progress} />
            <label className="task-field">
              <span className="field-label">What are you studying?</span>
              <input id="task" value={task} maxLength={200} placeholder="Chapter 4 problems, essay outline, flashcards…" onChange={(e) => setTask(e.target.value)} autoComplete="off" />
            </label>
            <ReadyCheck {...slots} />
            <div className="row">
              <button className="btn primary big" onClick={() => void C.startFocus(task)}>Start focus <Kbd>Enter</Kbd></button>
              <button className="btn ghost" onClick={() => C.go('settings')}>Edit routine</button>
            </div>
            <p className="quiet-line">
              {week.readyChecks === 0
                ? 'Your first ready check is waiting.'
                : `${week.readyChecks} ready check${week.readyChecks === 1 ? '' : 's'} this week · ${Math.round(week.focusMs / 60000)} min focused`}
              {' · '}{settings.routine.focusMinutes} min focus, then {routineMove(settings)}
            </p>
          </>
        )}
      </section>
      <aside className="fighter-card" aria-label="Your fighter">
        <p className="eyebrow">Your fighter</p>
        <Fighter state={fighter} size={200} reduced={reduced} />
        <XpBar p={progress} />
        <ul className="fighter-groups">
          <li>legs <b>{fighter.muscles.legs.level}</b></li>
          <li>arms <b>{fighter.muscles.arms.level}</b></li>
          <li>chest <b>{fighter.muscles.chest.level}</b></li>
          <li>core <b>{fighter.muscles.core.level}</b></li>
        </ul>
        <p className="fighter-note">{fighterNote(fighter)}</p>
        <div className="row">
          <button className="btn ghost small share-btn" onClick={() => setSharing(true)} data-testid="share-open">Make a share card</button>
          <button className="btn ghost small" onClick={() => C.go('flex')} data-testid="flex-open">{settings.flexCheck.enabled ? 'Flex timeline' : 'Flex check'}</button>
        </div>
        <ShareCardSheet open={sharing} onClose={() => setSharing(false)} />
      </aside>
      </div>
    </Shell>
  )
}

function FlexBanner({ phase }: { phase: 'open' | 'late' }): React.JSX.Element {
  return (
    <div className="flex-banner" role="status">
      <span><b>Flex check{phase === 'open' ? ' is open' : ''}</b> {phase === 'open' ? 'Two minutes, no posing.' : "Missed the ping? Take it now, it'll be marked late."}</span>
      <button className="btn small" onClick={() => C.go('flex')} data-testid="flex-banner">Take it</button>
    </div>
  )
}

function fighterNote(f: ReturnType<typeof fighterState>): string {
  const total = f.muscles.legs.lifetimeReps + f.muscles.arms.lifetimeReps + f.muscles.core.lifetimeReps
  if (total === 0) return 'Every camera-counted rep builds muscle. Start with one set.'
  if (f.faded) return 'Gone a little soft from missed quotas. One set starts winning it back.'
  return 'Built from camera-counted reps only.'
}
