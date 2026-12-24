import { useEffect, useState } from 'react'
import { exerciseById } from '@readyup/exercise'
import { FEEDS, PLACEMENT_MATCHES, formatGymRank, formatRank, decayOf, elapsedMs, fighterAt, fighterState, nextGear, nextPart, peakOf, type FighterState, type SessionRecord, type ProgressState, type MuscleGroup, homeLead, routineForChallenge, formatClock, progressState, remainingMs, weekTotals } from '@readyup/session'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { CoachLine } from '../ui/CoachLine'
import { RankEmblem } from '../ui/RankEmblem'
import { Fighter } from '../ui/Fighter'
import { RecapSheet } from '../ui/RecapSheet'
import { ShareCardSheet } from '../ui/ShareCardSheet'
import { UpdateBanner } from '../ui/Updates'
import { QuotaRow, XpBar } from '../ui/Progress'
import { Kbd, ReadyCheck, Shell, useKeys } from '../ui/kit'
import { partOfDay, routineMove, slotsFor } from './common'

export function Lobby(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const challengeView = useStore((s) => s.challenges)
  const active = useStore((s) => s.active)
  const recovered = useStore((s) => s.recovered)
  const history = useStore((s) => s.history)
  const [task, setTask] = useState('')
  const [sharing, setSharing] = useState(false)
  const [recapping, setRecapping] = useState(false)
  const t = C.now()
  const week = weekTotals(history, t)
  const progress = progressState(history, t, settings.dailyQuota)
  const fighter = fighterState(history, t, new Set(progress.days.filter((d) => d.missed && !d.frozen).map((d) => d.key)))
  const reduced = useStore((s) => s.reducedMotion)
  const best = peakOf(fighter)
  const routineGroups = (FEEDS[settings.routine.exerciseId] ?? []).map((x) => x.group)
  const unit = exerciseById(settings.routine.exerciseId).copy.unit
  // The decay moment: the first time Home shows today, a fighter that lost muscle overnight shrinks from where it was.
  const [shrinkFrom] = useState<FighterState | undefined>(() => decayMoment(fighter, t) ?? firstSetMoment(fighter, history, t))
  const game = C.chosenGame(settings)
  const isReady = active?.phase === 'ready'
  const inProgress = active && !isReady
  // With a game open nobody is about to study: the next action is a set.
  const playing = useStore((s) => s.coach?.mode === 'game')

  // A set you owe comes first. After that Home leads with what you actually do: sets, or focus.
  const isOwed = useStore((s) => s.coach?.owedSince != null)
  const [wantsFocus, setWantsFocus] = useState(false)
  const setFirst = playing || isOwed || (!wantsFocus && homeLead(history) === 'set')

  useKeys({
    Enter: () => (isReady ? void C.launch() : inProgress ? C.continueActive() : setFirst ? void C.startJustASet() : void C.startFocus(task)),
    d: () => { if (!active) void C.startJustASet() },
    f: () => { if (!active && setFirst && !playing && !isOwed) setWantsFocus(true) },
    h: () => C.go('history'),
    e: () => C.go('settings'),
    r: () => setRecapping(true),
    t: () => C.go('season')
  }, ['Enter'])

  useEffect(() => {
    if (!inProgress && !isReady && !setFirst) document.getElementById('task')?.focus()
  }, [inProgress, isReady, setFirst])

  // A waiting viewer challenge is the next Move set, so Home shows that set rather than the usual routine.
  const head = settings.challenges.enabled ? challengeView?.state.queue[0] : undefined
  const next = head ? { ...settings, routine: routineForChallenge(settings.routine, head) } : settings
  const owed = C.homeSet()
  const owedUnit = exerciseById(owed.exerciseId).copy.unit
  const slots = slotsFor(next, active, t)
  useStore((s) => s.rank) // re-render when rank readings arrive
  const track = C.track()
  return (
    <Shell title="Home">
      <div className="lobby-grid">
      <section className="lobby">
        <ChallengeBanner />
        <UpdateBanner />
        <p className="eyebrow">{partOfDay(t)}</p>
        <CoachLine />

        {isReady && (
          <>
            <h1 className="display">Ready.</h1>
            <ReadyCheck {...slots} />
            <div className="row">
              <button className="btn gold big" onClick={() => void C.launch()}>{game ? `Launch ${game.name}` : 'Pick a game'} <Kbd>Enter</Kbd></button>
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

        {!active && setFirst && (
          <>
            <h1 className="display">{isOwed ? 'One set owed.' : playing ? 'Between games?' : `Next up: ${owed.reps} ${owedUnit}.`}</h1>
            <QuotaRow p={progress} />
            <p className="lead">{isOwed
              ? `${owed.reps} ${owedUnit} and you're clear. Get it done before the alarm asks again.`
              : playing ? 'Get a set in while you queue. It counts for your gym rank, and the next alarm starts over.'
              : 'The camera counts, your gym rank moves, and your fighter grows.'}</p>
            <div className="row">
              <button className="btn primary big" onClick={() => void C.startJustASet()} data-testid="just-a-set">Do {owed.reps} {owedUnit} <Kbd>Enter</Kbd></button>
              {playing || isOwed
                ? <button className="btn ghost" onClick={() => void C.startFocus(task)}>Start focus instead</button>
                : <button className="btn" onClick={() => setWantsFocus(true)} data-testid="focus-first">Focus first <Kbd>F</Kbd></button>}
              <button className="btn ghost" onClick={() => C.goSettings('routine')}>Edit routine</button>
            </div>
          </>
        )}

        {!active && !setFirst && (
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
              <button className="btn" onClick={() => void C.startJustASet()} data-testid="just-a-set">Just a set <Kbd>D</Kbd></button>
              <button className="btn ghost" onClick={() => C.goSettings('routine')}>Edit routine</button>
            </div>
            <p className="quiet-line">
              {week.readyChecks === 0
                ? 'Your first ready check is waiting.'
                : `${week.readyChecks} ready check${week.readyChecks === 1 ? '' : 's'} this week · ${Math.round(week.focusMs / 60000)} min focused`}
              {' · '}{settings.routine.focusMinutes} min focus, then {routineMove(next)}
            </p>
          </>
        )}
      </section>
      <aside className="fighter-card" aria-label="Your fighter">
        <p className="eyebrow">Your fighter</p>
        <Fighter state={fighter} from={shrinkFrom} ghost={fighter.faded ? best : undefined} size={220} reduced={reduced} alive gearLevel={progress.level} rankGear={track?.worn ?? []} />
        <XpBar p={progress} />
        <ul className="fighter-groups">
          {(['legs', 'arms', 'chest', 'core'] as const).map((g) => (
            <li key={g}>{g} <b>{fighter.muscles[g].level}</b>{best.muscles[g].level > fighter.muscles[g].level && <span className="down" title={`Your best: ${best.muscles[g].level}`} aria-label={`down from ${best.muscles[g].level}`}>▾</span>}</li>
          ))}
        </ul>
        <GymRow />
        {track?.peak && (
          <p className={`lobby-rank t-${track.peak.tier}`} data-testid="lobby-rank">Overwatch <b>{formatRank(track.peak)}</b> · {track.worn.length}/9 season gear</p>
        )}
        {fighter.faded
          ? <DecayNote f={fighter} p={progress} groups={routineGroups} unit={unit} />
          : <p className="fighter-note">{fighterNote(fighter, progress.level, routineGroups, unit)}</p>}
        <div className="row">
          <button className="btn ghost small share-btn" onClick={() => setSharing(true)} data-testid="share-open">Make a share card</button>
          <button className="btn ghost small" onClick={() => setRecapping(true)} data-testid="recap-open" aria-keyshortcuts="R">Weekly recap clip</button>
          <button className="btn ghost small" onClick={() => C.go('flex')} data-testid="flex-open">{settings.flexCheck.enabled ? 'Flex timeline' : 'Flex check'}</button>
        </div>
        <ShareCardSheet open={sharing} onClose={() => setSharing(false)} />
        <RecapSheet open={recapping} onClose={() => setRecapping(false)} />
      </aside>
      </div>
    </Shell>
  )
}

/** The next viewer challenge. It becomes the Move set of the next ready check. */
function ChallengeBanner(): React.JSX.Element | null {
  const view = useStore((s) => s.challenges)
  const enabled = useStore((s) => s.settings.challenges.enabled)
  const head = view?.state.queue[0]
  if (!enabled || !head) return null
  const more = (view?.state.queue.length ?? 1) - 1
  return (
    <div className="flex-banner challenge-banner" role="status" data-testid="challenge-banner">
      <span><b>{head.viewer} challenged you: {head.reps} {exerciseById(head.exerciseId).name.toLowerCase()}</b> Your next set takes it.{more > 0 ? ` ${more} more waiting.` : ''}</span>
      <button className="btn ghost small" onClick={() => void window.readyup.challengeSkip()}>Skip</button>
    </div>
  )
}

/** Home plays the shrink once per day per launch, so it's a moment, not a loop. */
const shrinkSeen = new Set<string>()
function decayMoment(f: FighterState, t: number): FighterState | undefined {
  if (f.missedRun === 0) return undefined
  const day = new Date(t).toDateString()
  if (shrinkSeen.has(day)) return undefined
  shrinkSeen.add(day)
  return fighterAt(f, f.beforeRun)
}

/** Back from the very first set: the fighter grows its first muscle from bare bones, once. */
function firstSetMoment(f: FighterState, history: readonly SessionRecord[], t: number): FighterState | undefined {
  const only = history.length === 1 ? history[0] : undefined
  if (!only || t - only.completedAt > 5000) return undefined
  return fighterAt(f, { legs: 0, arms: 0, chest: 0, core: 0 })
}

const pct = (x: number): number => Math.max(1, Math.round(x * 100))
const list = (xs: readonly string[]): string => xs.map((x) => x.toLowerCase()).join(' and ')

/**
 * Decay, out loud (cv: "DEFINITELY ADD DECAY"). Dramatic but kind: what it cost, what it'll cost tonight, and the way
 * back, which is faster than the way up.
 */
function DecayNote({ f, p, groups, unit }: { f: FighterState; p: ProgressState; groups: readonly MuscleGroup[]; unit: string }): React.JSX.Element {
  const d = decayOf(f)
  // Muscle memory in your routine's reps when it feeds a group that shrank, otherwise in the group that shrank most.
  const memory = Math.max(0, ...groups.map((g) => d.memoryReps[g]))
  const other = (['legs', 'arms', 'chest', 'core'] as const).reduce((a, b) => (d.memoryReps[b] > d.memoryReps[a] ? b : a))
  const memoryWhat = memory > 0 ? `${memory} ${unit}` : `${d.memoryReps[other]} ${other === 'legs' ? 'leg' : other === 'arms' ? 'arm' : other} reps`
  const hit = f.missedRun > 0
    ? `${f.missedRun} missed day${f.missedRun === 1 ? '' : 's'}. Shrank ${pct(d.lostThisRun)}%.`
    : `${pct(d.lost)}% off your best.`
  const lost = f.missedRun > 0 ? d.lostThisRunParts : d.lostParts
  return (
    <div className="decay-note" data-testid="decay" role="status">
      <span className="decay-hit">{hit}</span>
      {lost.length > 0 && <span>Lost: {list(lost)}. It comes back.</span>}
      <span className="decay-memory">Muscle memory: your next <b>{memoryWhat}</b> rebuild double.</span>
      {!p.today.met && f.missedRun > 0 && <span>Miss today too and it shrinks {pct(f.nextFade)}% more tonight.</span>}
    </div>
  )
}

function fighterNote(f: ReturnType<typeof fighterState>, level: number, routineGroups: readonly MuscleGroup[], unit: string): string {
  const total = f.muscles.legs.lifetimeReps + f.muscles.arms.lifetimeReps + f.muscles.core.lifetimeReps
  if (total === 0) return 'Every camera-counted rep builds muscle. Start with one set.'
  const part = nextPart(f, routineGroups)
  if (part) return `${part.reps} more ${unit} and your fighter grows ${part.name.toLowerCase()}.`
  const next = nextGear(level)
  return next ? `Built from camera-counted reps only. ${next.name} unlocks at LV ${next.level}.` : 'Every piece of gear earned. Keep it: levels can drop.'
}

/** Your gym rank at a glance; opens the season screen (T). */
function GymRow(): React.JSX.Element {
  useStore((s) => s.history)
  const g = C.gym()
  return (
    <button className={`gym-row ${g.placed ? `t-${g.tier}` : ''}`} onClick={() => C.go('season')} data-testid="lobby-gym" aria-keyshortcuts="T">
      {g.placed ? <RankEmblem tier={g.tier} division={g.division} size={34} label={false} /> : <span className="gym-q" aria-hidden="true">?</span>}
      <span>
        {g.placed
          ? <>Gym <b>{formatGymRank(g)}</b> · {g.toNext ? `${g.toNext} SR to the next division` : 'top of the ladder'}</>
          : <>Gym rank: <b>{PLACEMENT_MATCHES - g.placementsLeft}/{PLACEMENT_MATCHES}</b> placements</>}
      </span>
    </button>
  )
}
