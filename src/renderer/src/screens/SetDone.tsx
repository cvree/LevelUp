import { useEffect, useRef, useState } from 'react'
import { exerciseById } from '@readyup/exercise'
import { cleanStreak, isFlawless } from '@readyup/session'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { SPARKS } from '../ui/LevelUpBurst'
import { ShareCardSheet } from '../ui/ShareCardSheet'
import { Kbd, Shell, useKeys } from '../ui/kit'
import { GrowthMoment, RankGain } from './Ready'

/** Long enough to enjoy from across the room, short enough to make the next match. */
export const BACK_AFTER_S = 8
/** A question on screen gets longer. */
const BACK_AFTER_ASK_S = 15

/**
 * The finish of a set between games: what you paid, what it earned, then your game comes back by itself, so nothing
 * here needs a key or a mouse. Enter goes back now, Escape stays.
 */
export function SetDone(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const finished = useStore((s) => s.finished)
  const history = useStore((s) => s.history)
  const reduced = useStore((s) => s.reducedMotion)
  const [sharing, setSharing] = useState(false)
  const [asking] = useState(() => settings.coach.enabled && settings.coach.handsFree === null && finished?.backTo != null)
  const total = asking ? BACK_AFTER_ASK_S : BACK_AFTER_S
  const [left, setLeft] = useState(total)
  const backRef = useRef<HTMLButtonElement>(null)
  const record = history.find((r) => r.id === finished?.id)
  const back = finished?.backTo ?? null
  const leave = (): void => (back ? void C.backFromSet() : C.stayAfterSet())
  const answer = (handsFree: boolean): void => void C.updateSettings({ coach: { ...settings.coach, handsFree } })
  const offer = asking && settings.coach.handsFree === null
  useKeys({
    Enter: leave,
    Escape: () => C.stayAfterSet(),
    s: () => setSharing(true),
    ...(offer ? { y: () => answer(true), n: () => answer(false) } : {})
  })
  useEffect(() => backRef.current?.focus(), [])
  useEffect(() => {
    if (!back || sharing) return
    const id = window.setInterval(() => setLeft((n) => n - 1), 1000)
    return () => window.clearInterval(id)
  }, [back, sharing])
  useEffect(() => {
    if (left <= 0) void C.backFromSet()
  }, [left])
  if (!record) return <Shell title="Set done"><button className="btn primary big" onClick={() => C.stayAfterSet()}>Home</button></Shell>

  const verdict = record.matches[0]?.result
  const unit = exerciseById(record.move.exerciseId).copy.unit
  const streak = cleanStreak(history)
  const before = cleanStreak(history.filter((r) => r.id !== record.id))
  const flawless = isFlawless(record.move)
  const word = verdict === 'loss' ? 'TILT PAID' : verdict === 'win' ? 'LAP DONE' : 'SET DONE'
  return (
    <Shell title="Set done">
      <section className={`ready setdone ${reduced ? 'calm' : 'animate'}`} data-testid="set-done">
        {!reduced && <div className="lvl-sparks set-sparks" aria-hidden="true">{SPARKS.map((p, i) => <i key={i} style={{ '--a': `${p.a}deg`, '--d': `${p.d}px`, '--s': `${p.s}px` } as React.CSSProperties} />)}</div>}
        <div className="setdone-main">
        <p className="eyebrow">{finished?.viewer ? `${finished.viewer} called it. You did it.` : verdict === 'loss' ? 'You lost the match, not the set.' : verdict === 'win' ? 'Won the match. Won the set.' : 'Every rep, camera-counted.'}</p>
        <h1 className="readyword setword">{word}<em>.</em></h1>
        <p className="setdone-reps">
          <b>{record.move.cameraCounted}</b> {unit}
          {flawless && <span className="chip-hype" data-testid="flawless">Flawless</span>}
          <span className="setdone-streak" data-testid="clean-streak">{streakLine(streak.now, before)}</span>
        </p>
        <RankGain history={history} sessionId={record.id} quota={settings.dailyQuota} reduced={reduced} />
        {offer && (
          <div className="card offer" role="group" aria-label="Hands-free sets" data-testid="hands-free-offer">
            <p><strong>Next time, skip the keyboard?</strong> When the alarm rings, LevelUp turns the camera on and starts once you're in position. The picture stays on this PC.</p>
            <div className="row tight">
              <button className="btn" onClick={() => answer(true)}>Yes, hands-free <Kbd>Y</Kbd></button>
              <button className="btn ghost" onClick={() => answer(false)}>No thanks <Kbd>N</Kbd></button>
            </div>
          </div>
        )}
        <div className="row">
          <button ref={backRef} className="btn gold big back-btn" onClick={leave} data-testid="set-back">
            {back && !reduced && !sharing && <i className="back-fill" style={{ animationDuration: `${total}s` }} aria-hidden="true" />}
            <span>{back ? (back === 'work' ? 'Back to work' : `Back to ${back}`) : 'Done'}{back ? <span className="back-n" aria-hidden="true"> in {Math.max(0, left)}</span> : null} <Kbd>Enter</Kbd></span>
          </button>
          <button className="btn ghost" onClick={() => setSharing(true)}>Share card <Kbd>S</Kbd></button>
          {back && <button className="btn ghost" onClick={() => C.stayAfterSet()}>Stay here <Kbd>Esc</Kbd></button>}
        </div>
        </div>
        <GrowthMoment history={history} sessionId={record.id} quota={settings.dailyQuota} reduced={reduced} />
        <ShareCardSheet open={sharing} onClose={() => setSharing(false)} sessionId={record.id} />
      </section>
    </Shell>
  )
}

function streakLine(now: number, before: { now: number; best: number }): string {
  if (now > before.best && before.best > 0) return `${now} clean in a row. Your best yet.`
  if (now >= before.now) return `${now} clean in a row`
  return now > 0 ? `${now} clean in a row. New streak.` : 'New streak starts next set.'
}
