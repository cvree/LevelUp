import type { ProgressState } from '@readyup/session'

/** Today's camera-counted quota as a ring, the streak, and freezes. One quiet row; loud only when it matters. */
export function QuotaRow({ p }: { p: ProgressState }): React.JSX.Element {
  const r = 17
  const c = 2 * Math.PI * r
  return (
    <div className={`quota-row ${p.today.met ? 'met' : ''} ${p.streakAtRisk ? 'at-risk' : ''}`} data-testid="quota-row">
      <svg className="quota-ring" viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
        <circle className="track" cx="22" cy="22" r={r} />
        <circle className="fill" cx="22" cy="22" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - p.today.percent)} transform="rotate(-90 22 22)" />
      </svg>
      <p className="quota-text">
        <strong data-testid="quota-count">{p.today.reps}/{p.quota}</strong> reps today
        <span>{quotaLine(p)}</span>
      </p>
      <p className="streak" aria-label={`${p.streak}-day streak${p.freezes ? `, ${p.freezes} streak freeze${p.freezes === 1 ? '' : 's'}` : ''}`}>
        <Flame lit={p.streak > 0} />
        <strong>{p.streak}</strong>
        {p.freezes > 0 && <span className="freezes">+{p.freezes} freeze{p.freezes === 1 ? '' : 's'}</span>}
      </p>
    </div>
  )
}

function quotaLine(p: ProgressState): string {
  if (p.today.met) return p.streak > 1 ? `Quota done. ${p.streak}-day streak.` : 'Quota done. Streak started.'
  if (p.streakAtRisk) return `${p.today.remaining} to go or your ${p.streak}-day streak breaks tonight.`
  if (p.xp > 0 && p.days.at(-2)?.missed) return `${p.today.remaining} to go. Yesterday cost you XP; win it back.`
  return `${p.today.remaining} to go. The camera counts every set.`
}

function Flame({ lit }: { lit: boolean }): React.JSX.Element {
  return (
    <svg className={`flame ${lit ? 'lit' : ''}`} viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M12 2c1 3.5 5 5.6 5 10.5A5 5 0 0 1 12 18a5 5 0 0 1-5-5.5c0-2 1-3.4 2.2-4.6.2 1.6 1 2.6 2 3C11 8 11.2 4.8 12 2Z" />
      <path className="core" d="M12 11c.8 1.6 2.4 2.5 2.4 4.3a2.4 2.4 0 0 1-4.8 0c0-1.2.7-2 1.3-2.6.1.7.5 1.1 1 1.3-.3-1-.2-2 .1-3Z" />
    </svg>
  )
}

/** Level and XP bar. */
export function XpBar({ p }: { p: ProgressState }): React.JSX.Element {
  return (
    <div className="xp" data-testid="xp">
      <p className="fighter-level">LV {p.level}</p>
      <div className="xp-bar" role="progressbar" aria-label="XP to next level" aria-valuemin={0} aria-valuemax={p.xpForNextLevel} aria-valuenow={p.xpIntoLevel}>
        <span style={{ width: `${Math.round((p.xpIntoLevel / p.xpForNextLevel) * 100)}%` }} />
      </div>
      <p className="xp-text">{p.xpIntoLevel}/{p.xpForNextLevel} XP</p>
    </div>
  )
}
