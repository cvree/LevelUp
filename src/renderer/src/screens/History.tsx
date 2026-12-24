import { useState } from 'react'
import { EXERCISE_NAMES, exerciseById } from '@readyup/exercise'
import {
  activityWeeks, careerTotals, cleanStreak, formatClock, isFlawless, isSetOnly, isSkipped, localDayKey, type ActivityDay, type GymEvent, type SessionRecord
} from '@readyup/session'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Kbd, Sheet, Shell, useKeys } from '../ui/kit'
import { moveSummary, taskWord } from './common'

const PAGE = 20

/** Your match history: every set with its result and what it did to your rank, under twelve weeks of days. */
export function History(): React.JSX.Element {
  const history = useStore((s) => s.history)
  const active = useStore((s) => s.active)
  const quota = useStore((s) => s.settings.dailyQuota)
  const [open, setOpen] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const empty = history.length === 0
  const first = (): void => (active ? C.go('lobby') : void C.startJustASet())
  useKeys({ Escape: () => C.go('lobby'), ...(empty ? { Enter: first } : {}) })
  const t = C.now()

  if (empty) {
    return (
      <Shell title="History">
        <section className="history">
          <p className="eyebrow">Match history</p>
          <h1 className="display">Nothing yet. One set fixes that.</h1>
          <p className="lead">Every set lands here with its reps, the match before it and what it did to your gym rank.</p>
          <div className="row"><button className="btn primary big" onClick={first}>{active ? 'Back to your ready check' : 'Do a set'} <Kbd>Enter</Kbd></button></div>
        </section>
      </Shell>
    )
  }

  const totals = careerTotals(history)
  const sr = new Map(C.gym().events.filter((e) => e.sessionId !== null).map((e) => [e.sessionId, e]))
  const sorted = [...history].sort((a, b) => b.completedAt - a.completedAt)
  const selected = history.find((s) => s.id === open) ?? null
  const hours = totals.focusMs / 3_600_000
  const clean = cleanStreak(history).best
  const tiles: Array<[string, string]> = [
    [String(totals.sets), totals.sets === 1 ? 'set' : 'sets'],
    [String(totals.bestDay), 'best day'],
    ...(clean > 0 ? [[String(clean), 'clean in a row']] as Array<[string, string]> : []),
    ...(totals.wins + totals.losses > 0 ? [[`${totals.wins}–${totals.losses}`, 'wins and losses']] as Array<[string, string]> : []),
    [hours >= 10 ? `${Math.round(hours)} h` : `${Math.round(totals.focusMs / 60_000)} min`, 'focused']
  ]
  return (
    <Shell title="History">
      <section className="history">
        <p className="eyebrow">Match history</p>
        <h1 className="display">{totals.reps.toLocaleString()} <em>{totals.reps === 1 ? 'rep' : 'reps'}</em></h1>
        <p className="lead">All of them counted by the camera.</p>
        <dl className="career" data-testid="career">
          {tiles.map(([v, k]) => <div key={k}><dt>{v}</dt><dd>{k}</dd></div>)}
        </dl>
        <Activity weeks={activityWeeks(history, t, quota)} quota={quota} />
        {byDay(sorted.slice(0, shown), t).map(([day, records]) => (
          <section key={day} className="day" aria-label={day}>
            <h2 className="day-head"><span>{day}</span><span>{records.reduce((n, r) => n + r.move.cameraCounted, 0)} reps</span></h2>
            <ul className="sessions">
              {records.map((r) => <Row key={r.id} r={r} ev={sr.get(r.id)} onOpen={() => setOpen(r.id)} />)}
            </ul>
          </section>
        ))}
        {sorted.length > shown && <div className="row"><button className="btn" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, sorted.length - shown)} more</button></div>}
      </section>
      <Details record={selected} onClose={() => setOpen(null)} />
    </Shell>
  )
}

/** Twelve weeks of days. The brighter the square, the further past your quota you went. */
function Activity({ weeks, quota }: { weeks: ActivityDay[][]; quota: number }): React.JSX.Element {
  const past = weeks.flat().filter((d) => !d.future)
  const met = past.filter((d) => d.level >= 3).length
  return (
    <figure className="activity">
      <div className="activity-grid" role="img" aria-label={`The last ${weeks.length} weeks: quota met on ${met} ${met === 1 ? 'day' : 'days'}.`}>
        {weeks.flat().map((d) => (
          <i key={d.key} className={`l${d.level} ${d.isToday ? 'today' : ''} ${d.future ? 'future' : ''}`}
            title={d.future ? undefined : `${new Date(d.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${d.reps} ${d.reps === 1 ? 'rep' : 'reps'}`} />
        ))}
      </div>
      <figcaption>
        <span><b>{met}</b> {met === 1 ? 'day' : 'days'} at quota in {weeks.length} weeks</span>
        <span className="activity-key" aria-hidden="true">0 {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`l${l}`} />)} {quota * 2}+ reps</span>
      </figcaption>
    </figure>
  )
}

function byDay(records: readonly SessionRecord[], now: number): Array<[string, SessionRecord[]]> {
  const today = new Date(now)
  const yesterday = localDayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12).getTime())
  const days = new Map<string, SessionRecord[]>()
  for (const r of records) {
    const key = localDayKey(r.completedAt)
    const name = key === localDayKey(now) ? 'Today' : key === yesterday ? 'Yesterday'
      : new Date(r.completedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', ...(new Date(r.completedAt).getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })
    days.set(name, [...(days.get(name) ?? []), r])
  }
  return [...days]
}

function Row({ r, ev, onOpen }: { r: SessionRecord; ev: GymEvent | undefined; onOpen: () => void }): React.JSX.Element {
  const result = r.matches.find((m) => m.result !== null)?.result ?? null
  const skipped = isSkipped(r.move)
  const reps = `${r.move.cameraCounted} ${exerciseById(r.move.exerciseId).copy.unit}`
  const delta = ev && ev.kind !== 'unranked' ? ev.delta : null
  return (
    <li>
      <button className={`session-row ${result ?? ''} ${skipped ? 'skipped' : ''}`} onClick={onOpen}>
        <span className="when">{new Date(r.completedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
        <span className="what">
          <b>{skipped ? 'Set skipped' : r.status === 'ended_early' && r.move.cameraCounted === 0 ? 'Ended early' : r.move.override ? 'Override' : reps}</b>
          {isFlawless(r.move) && <span className="badge flawless">Flawless</span>}
          <small>{r.task || (isSetOnly(r) ? 'Just a set' : 'Focus session')}{r.focus.measuredMs > 0 ? ` · ${formatClock(r.focus.measuredMs)} focused` : ''}</small>
        </span>
        <span className="result">{result === 'win' ? 'Victory' : result === 'loss' ? 'Defeat' : result === 'draw' ? 'Draw' : ''}</span>
        <span className={`sr ${delta !== null && delta < 0 ? 'neg' : ''}`}>{delta === null ? '' : `${delta < 0 ? '−' : '+'}${Math.abs(delta)} SR`}</span>
      </button>
    </li>
  )
}

const RESULT = { win: 'Victory', loss: 'Defeat', draw: 'Draw' } as const

function Details({ record: r, onClose }: { record: SessionRecord | null; onClose: () => void }): React.JSX.Element {
  return (
    <Sheet open={!!r} title={r ? new Date(r.completedAt).toLocaleString(undefined, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''} onClose={onClose}
      actions={<button className="btn primary" onClick={onClose} data-autofocus>Close</button>}>
      {r && (
        <>
          <dl className="details">
            <div><dt>Set</dt><dd>{EXERCISE_NAMES[r.move.exerciseId] ?? r.move.exerciseId}: {r.move.override || r.move.corrections.length ? moveSummary(r.move) : `${r.move.cameraCounted} of ${r.move.target}, camera-counted`}</dd></div>
            {!isSetOnly(r) && <div><dt>Focus</dt><dd>{formatClock(r.focus.measuredMs)} measured of {formatClock(r.focus.targetMs)}{r.focus.pauseCount ? ` · ${r.focus.pauseCount} pause${r.focus.pauseCount === 1 ? '' : 's'}` : ''}{r.focus.endedEarly ? ' · ended early' : ''}</dd></div>}
            {!isSetOnly(r) && <div><dt>Task</dt><dd>{r.task || 'No task named'} · {taskWord(r.taskResult)}</dd></div>}
            {r.move.corrections.length > 0 && (
              <div><dt>Corrections</dt><dd><ul className="plain">{r.move.corrections.map((c, i) => <li key={i}>{c.delta > 0 ? '+1' : '−1'} at {new Date(c.t).toLocaleTimeString()} (camera count was {c.cameraCountAtTime})</li>)}</ul></dd></div>
            )}
            {r.launches.length > 0 && <div><dt>Played</dt><dd>{r.launches.map((l) => `${l.gameName}${l.ok ? '' : ' (didn\'t open)'} at ${new Date(l.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`).join(', ')}</dd></div>}
            {r.matches.length > 0 && <div><dt>Match</dt><dd>{r.matches.map((m) => `${m.result ? RESULT[m.result] : 'Played'}${m.note ? ` (${m.note})` : ''}`).join(', ')}</dd></div>}
          </dl>
          <div className="row" role="group" aria-label="Log a match">
            <span className="field-label">Log a match</span>
            {(['win', 'loss', 'draw', null] as const).map((res) => (
              <button key={String(res)} className="btn small" onClick={() => void C.logMatch(r.id, res)}>{res ? RESULT[res] : 'Just played'}</button>
            ))}
          </div>
          <p className="fine">Overwatch 2 and Marvel Rivals results come from the end screen when LevelUp reads one. A match you log here is a note: it never changes your reps or SR.</p>
        </>
      )}
    </Sheet>
  )
}
