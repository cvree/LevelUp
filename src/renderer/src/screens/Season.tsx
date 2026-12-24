import { useState } from 'react'
import { exerciseById } from '@readyup/exercise'
import {
  PLACEMENT_MATCHES, RANKED_SET_REPS, SR, formatGymRank, gymLine, rivalryLine, type GymEvent,
  OW_ROLES, OW_TIERS, ROLE_NAME, TIER_NAME, fighterState, formatRank, latestByRole, progressState, seasonReadings, trackLine,
  type OwRole, type OwTier, type RankReading, type Rung
} from '@readyup/session'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Fighter } from '../ui/Fighter'
import { Kbd, Shell, useKeys } from '../ui/kit'
import { RankEmblem, SrBar } from '../ui/RankEmblem'

/**
 * "Gym rat to Grandmaster": the Overwatch season track. Your real rank climbs one lane, your camera-counted reps climb
 * the other, and a rung's gear goes on your fighter only when both reach it. Rank is typed in or, when switched on,
 * read from your own public Blizzard profile; each reading says which.
 */
export function Season(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const rank = useStore((s) => s.rank)
  const history = useStore((s) => s.history)
  const reduced = useStore((s) => s.reducedMotion)
  const [editing, setEditing] = useState(false)
  const o = settings.owRank
  const t = C.track()
  const profileOn = o.profile && Boolean(o.battleTag)
  const checking = rank?.checking ?? false

  const primary = (): void => {
    if (profileOn) void C.checkRankNow()
    else setEditing(true)
  }
  useKeys({
    Enter: () => {
      if (editing) document.querySelector<HTMLFormElement>('.rank-form')?.requestSubmit()
      else if (!checking) primary()
    },
    s: () => setEditing(true),
    Escape: () => (editing ? setEditing(false) : C.go('lobby'))
  }, ['Enter'])

  if (!rank || !t) return <Shell title="Rank"><p className="lead">Loading…</p></Shell>
  const now = C.now()
  const progress = progressState(history, now, settings.dailyQuota)
  const fighter = fighterState(history, now, new Set(progress.days.filter((d) => d.missed && !d.frozen).map((d) => d.key)))
  const latest = latestByRole(seasonReadings(rank.file, 'best'))
  const unit = exerciseById(settings.routine.exerciseId).copy.unit
  const season = rank.file.season

  return (
    <Shell title="Rank">
      <div className="lobby-grid season-grid">
        <section className="season">
          <p className="eyebrow">Season track · Overwatch{season.number !== null ? ` · season ${season.number}` : ''}</p>
          <h1 className="display">Gym rat to <em>{TIER_NAME[o.goal]}</em></h1>
          <p className="lead season-line" data-testid="track-line">{trackLine(t, unit)}</p>

          {latest.length > 0 && (
            <ul className="rank-chips" aria-label="Your ranks this season">
              {latest.map((r) => <RankChip key={r.role} r={r} />)}
            </ul>
          )}

          {editing
            ? <RankForm onDone={() => setEditing(false)} last={latest[0] ?? null} focus={o.focus} />
            : (
              <div className="row">
                <button className="btn primary big" onClick={primary} disabled={checking} data-testid="season-primary">
                  {profileOn ? (checking ? 'Checking your profile…' : 'Check my rank') : latest.length ? 'Update my rank' : 'Set my rank'} <Kbd>Enter</Kbd>
                </button>
                {profileOn
                  ? <button className="btn ghost" onClick={() => setEditing(true)}>Type it in instead <Kbd>S</Kbd></button>
                  : <button className="btn ghost" onClick={() => C.goSettings('games')}>Read it from my Blizzard profile</button>}
              </div>
            )}
          <ProfileStatus />
          <GymPanel unit={unit} ow={t.peak} />

          <ol className="ladder" aria-label="Season track, Champion at the top">
            {[...t.rungs].reverse().map((r) => <RungRow key={r.tier} r={r} reps={t.reps} goal={o.goal === r.tier} unit={unit} />)}
          </ol>

          <p className="fine">
            The rank lane uses your best rank this season{o.focus === 'best' ? ' across roles' : ` as ${ROLE_NAME[o.focus].toLowerCase()}`}, so a bad night never takes gear back.
            The gym lane counts camera-counted reps since the season started ({t.reps} so far); skipped sets add nothing.
            LevelUp never touches the game, so there's nothing for anti-cheat to see.
          </p>
          {rank.file.pastSeasons.length === 0 && season.number === null && <p className="fine">Your first season also counts the last two weeks of reps.</p>}
          <SeasonFooter />
        </section>
        <aside className="fighter-card season-fighter" aria-label="Your fighter in season gear">
          <p className="eyebrow">Season gear</p>
          <Fighter state={fighter} size={260} reduced={reduced} alive gearLevel={progress.level} rankGear={t.worn} />
          <p className="fighter-level" data-testid="worn-count">{t.worn.length}<small> / {t.rungs.length}</small></p>
          <p className="fighter-note">{t.worn.length ? `Wearing: ${t.rungs.filter((r) => r.worn).map((r) => r.name.toLowerCase()).join(', ')}.` : 'Gear shows up here when your rank and your reps both reach a rung.'}</p>
        </aside>
      </div>
    </Shell>
  )
}

/** Gym rank: SR from every ready check, set against your Overwatch rank. */
function GymPanel({ unit, ow }: { unit: string; ow: RankReading | null }): React.JSX.Element {
  useStore((s) => s.history)
  const g = C.gym()
  const rivalry = rivalryLine(g, ow)
  const recent = g.events.filter((e) => e.kind !== 'unranked').slice(-4).reverse()
  return (
    <section className={`gym-panel card ${g.placed ? `t-${g.tier}` : ''}`} aria-label="Your gym rank" data-testid="gym-panel">
      <div className="gym-head">
        {g.placed ? <RankEmblem tier={g.tier} division={g.division} size={92} /> : <span className="gym-q big" aria-hidden="true">?</span>}
        <div className="gym-title">
          <p className="eyebrow">Gym rank{g.placed ? ` · ${g.sr} SR` : ''}</p>
          <p className="gym-name" data-testid="gym-name">{g.placed ? formatGymRank(g) : `Placements ${PLACEMENT_MATCHES - g.placementsLeft}/${PLACEMENT_MATCHES}`}</p>
          {g.placed && <SrBar g={g} />}
        </div>
      </div>
      <p className="gym-line" data-testid="gym-line">{gymLine(g, unit)}</p>
      {rivalry && <p className="gym-rivalry" data-testid="gym-rivalry">{rivalry}</p>}
      {g.placed && <p className="fine">{g.shield ? 'Demotion protection ready: your next drop stops at the division line.' : 'Demotion protection used. One full set charges it again.'}</p>}
      {recent.length > 0 && (
        <ol className="gym-matches" aria-label="Recent ranked ready checks, newest first">
          {recent.map((e) => <GymMatch key={`${e.at}-${e.kind}`} e={e} />)}
        </ol>
      )}
      <p className="fine">Every ready check is a ranked match. Only camera-counted reps move your SR; sets under {RANKED_SET_REPS} reps earn less, and a skipped set costs {-SR.skippedSet}. A missed day costs {-SR.missedDay} SR, and a streak freeze covers it.</p>
    </section>
  )
}

function GymMatch({ e }: { e: GymEvent }): React.JSX.Element {
  const word = e.kind === 'decay' ? 'Missed day' : e.kind === 'win' ? 'Win' : 'Loss'
  const when = new Date(e.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
  return (
    <li className={`gym-match ${e.kind}`}>
      <span className="gm-kind">{word}{e.placement ? ' · placement' : ''}</span>
      <span className="gm-why">{e.kind === 'decay' ? 'Quota not met' : e.parts.map((p) => p.label).join(' · ')}</span>
      <span className="gm-when">{when}</span>
      <b className="gm-sr">{e.delta >= 0 ? '+' : '−'}{Math.abs(e.delta)}</b>
    </li>
  )
}

function RankChip({ r }: { r: RankReading }): React.JSX.Element {
  return (
    <li className={`rank-chip t-${r.tier}`} data-testid={`rank-chip-${r.role}`}>
      <span className="rank-role">{ROLE_NAME[r.role]}</span>
      <b>{formatRank(r)}</b>
      <span className="rank-src">{r.source === 'profile' ? 'from your profile' : 'you entered'}</span>
    </li>
  )
}

function RungRow({ r, reps, goal, unit }: { r: Rung; reps: number; goal: boolean; unit: string }): React.JSX.Element {
  const gym = Math.min(1, reps / r.reps)
  const state = r.worn ? 'worn' : r.rankReached ? 'rank' : r.gymReached ? 'gym' : 'locked'
  const words = r.worn ? 'Wearing it'
    : r.rankReached ? `Earned in game. ${r.reps - reps} more ${unit} to wear it`
    : r.gymReached ? `Body's ready. Climb to ${TIER_NAME[r.tier]}`
    : `${TIER_NAME[r.tier]} and ${r.reps} season ${unit}`
  return (
    <li className={`rung t-${r.tier} is-${state} ${goal ? 'is-goal' : ''}`} data-testid={`rung-${r.tier}`} data-state={state}>
      <span className="rung-tier">{TIER_NAME[r.tier]}{goal && <span className="rung-goal">Goal</span>}</span>
      <span className="rung-gear">{r.name}</span>
      <span className="rung-lanes" role="img" aria-label={words}>
        <span className={`lane lane-rank ${r.rankReached ? 'on' : ''}`} aria-hidden="true">Rank</span>
        <span className={`lane lane-gym ${r.gymReached ? 'on' : ''}`} aria-hidden="true"><i style={{ width: `${Math.round(gym * 100)}%` }} />Gym</span>
      </span>
      <span className="rung-words" aria-hidden="true">{words}</span>
    </li>
  )
}

function RankForm({ onDone, last, focus }: { onDone: () => void; last: RankReading | null; focus: 'best' | OwRole }): React.JSX.Element {
  const [role, setRole] = useState<OwRole>(focus !== 'best' ? focus : last?.role ?? 'damage')
  const [tier, setTier] = useState<OwTier>(last?.tier ?? 'gold')
  const [division, setDivision] = useState<number>(last?.division ?? 3)
  const save = async (): Promise<void> => {
    await C.setRank(role, tier, division)
    onDone()
  }
  return (
    <form className="card rank-form" aria-label="Set your rank" onSubmit={(e) => { e.preventDefault(); void save() }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onDone() } }}>
      <div className="set-grid">
        <label className="field">
          <span className="field-label">Role</span>
          <select value={role} onChange={(e) => setRole(e.target.value as OwRole)} data-testid="rank-role" autoFocus>
            {OW_ROLES.map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Rank</span>
          <select value={tier} onChange={(e) => setTier(e.target.value as OwTier)} data-testid="rank-tier">
            {OW_TIERS.map((x) => <option key={x} value={x}>{TIER_NAME[x]}</option>)}
          </select>
        </label>
        <fieldset className="radios division">
          <legend className="field-label">Division</legend>
          {[5, 4, 3, 2, 1].map((d) => (
            <label key={d} className="radio"><input type="radio" name="division" checked={division === d} onChange={() => setDivision(d)} data-testid={`rank-div-${d}`} /> {d}</label>
          ))}
        </fieldset>
      </div>
      <p className="fine">Saved as "you entered", shown apart from anything read from your profile.</p>
      <div className="row">
        <button className="btn primary" type="submit" data-testid="rank-save">Save {TIER_NAME[tier]} {division} <Kbd>Enter</Kbd></button>
        <button className="btn ghost" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

function ProfileStatus(): React.JSX.Element | null {
  const o = useStore((s) => s.settings.owRank)
  const last = useStore((s) => s.rank?.file.lastCheck ?? null)
  if (!o.profile || !o.battleTag) return null
  const when = last ? ago(C.now() - last.at) : null
  const words = !last ? `Reading ${o.battleTag.replace('-', '#')} from overwatch.blizzard.com.`
    : last.outcome === 'ok' ? `Read from ${o.battleTag.replace('-', '#')}'s public profile ${when}. Checks again a few minutes after each match.`
    : last.outcome === 'no_ranks' ? `No ranks on that profile ${when}. It may be private: in Overwatch, Options, Social, set Career profile visibility to Public.`
    : last.outcome === 'not_found' ? `No profile for ${o.battleTag.replace('-', '#')} ${when}. Check the BattleTag in Settings.`
    : `Couldn't reach the profile site ${when}. LevelUp tries again later.`
  return <p className={`fine ${last && last.outcome !== 'ok' ? 'warn' : ''}`} role="status" data-testid="profile-status">{words}</p>
}

function SeasonFooter(): React.JSX.Element {
  const rank = useStore((s) => s.rank)
  const [sure, setSure] = useState(false)
  const past = rank?.file.pastSeasons.at(-1)
  return (
    <div className="season-footer">
      {past && (
        <p className="fine" data-testid="past-season">
          Last season{past.number !== null ? ` (${past.number})` : ''}: {past.peak ? `peaked at ${formatRank(past.peak)}` : 'no rank'}, {past.reps} reps, {past.worn} of 9 gear.
        </p>
      )}
      {sure
        ? (
          <div className="row tight">
            <span className="fine">Close this season? Gear starts again from bronze; this season is kept in your history.</span>
            <button className="btn small" onClick={() => { void C.newSeason(); setSure(false) }} data-testid="season-new-confirm">Start a new season</button>
            <button className="btn small ghost" onClick={() => setSure(false)}>Keep this one</button>
          </div>
        )
        : <button className="btn small ghost" onClick={() => setSure(true)} data-testid="season-new">New Overwatch season?</button>}
      <p className="fine">With profile reading on, a new Overwatch season starts a new track by itself.</p>
    </div>
  )
}

function ago(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`
}
