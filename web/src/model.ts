import { fighterParts, fighterState, newParts, nextPart, type FighterState } from '../../packages/session/src/fighter'
import { DIVISION_SR, formatGymRank, gymRank, type GymRank } from '../../packages/session/src/gym-rank'
import { DEFAULT_RESULT_REPS } from '../../packages/session/src/coach'
import { DEFAULT_DAILY_QUOTA, progressState, type ProgressState } from '../../packages/session/src/progress'
import type { SessionRecord } from '../../packages/session/src/schemas'
import type { WidgetState } from '../../src/shared/ipc'

/**
 * The landing page's what-ifs, without the page. Made-up histories go through the app's own fighter, XP and gym rank
 * code, so the site can't promise something the app doesn't do. Asserted in web/test/model.test.ts.
 */
/** Noon on a fixed day, so a visitor's clock or a clock change never moves a set to another day. */
const START = new Date(2026, 0, 5, 12).getTime()
const dayAt = (i: number): number => {
  const d = new Date(START)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 12).getTime()
}

let ids = 0
function set(at: number, exerciseId: string, target: number, reps: number, extra: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: `site-${++ids}`, startedAt: at - 60_000, completedAt: at, status: 'ready', routine: { focusMinutes: 25, exerciseId, reps: target, gameId: null }, task: '',
    focus: { measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId, target, cameraCounted: reps, corrections: [], override: null, completedAt: at }, launches: [], matches: [], ...extra
  }
}

/** One day of the routine on the page: three full sets of ten, thirty reps. */
const ROUTINE = ['push_up', 'squat', 'sit_up'] as const
const oneDay = (i: number): SessionRecord[] => ROUTINE.map((e, k) => set(dayAt(i) + k * 3_600_000, e, 10, 10))
const daysOf = (n: number): SessionRecord[] => Array.from({ length: n }, (_, i) => oneDay(i)).flat()

export const SHOW_MAX = 180
export const SKIP_MAX = 30

export interface Season {
  fighter: FighterState
  best: FighterState
  progress: ProgressState
  rank: GymRank
  /** Parts lost since the best day. */
  lost: string[]
  next: ReturnType<typeof nextPart>
  shown: number
}

/** `show` days of thirty reps, then `skip` days of nothing. Read the morning after. */
export function season(show: number, skip: number): Season {
  const records = daysOf(show)
  const missed = (now: number): ReadonlySet<string> => new Set(progressState(records, now).days.filter((d) => d.missed && !d.frozen).map((d) => d.key))
  const now = dayAt(show + skip) - 6 * 3_600_000
  const then = dayAt(show) - 6 * 3_600_000
  const fighter = fighterState(records, now, missed(now))
  const best = fighterState(records, then, missed(then))
  return {
    fighter, best, progress: progressState(records, now), rank: gymRank(records, now, DEFAULT_DAILY_QUOTA), lost: newParts(fighter, best),
    next: nextPart(fighter), shown: Object.values(fighterParts(fighter)).filter((k) => k > 0).length
  }
}

/** The line under the fighter: what these days did, in words. */
export function seasonLine(show: number, skip: number, s: Season): string {
  if (show === 0) return 'Day one. Bones only, no rank. Everybody starts here.'
  if (skip === 0) {
    const next = s.next ? ` ${s.next.reps} more ${GROUP_REPS[s.next.group]} for ${s.next.name.toLowerCase()}.` : ' Every part is in. Now it fills out.'
    return `${plural(show, 'day')}, ${(show * 30).toLocaleString('en-US')} reps.${next}`
  }
  const gone = s.lost.length ? `Gone: ${s.lost.join(', ').toLowerCase()}.` : 'Smaller, but nothing gone yet.'
  return `${plural(skip, 'day')} off. ${gone} Come back and it rebuilds twice as fast.`
}
const GROUP_REPS = { arms: 'push-ups', chest: 'push-ups', legs: 'squats', core: 'sit-ups' } as const
const plural = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`

/** The fighter after its very first set. */
export const firstSet = (reps: number): FighterState => fighterState([set(dayAt(0), 'push_up', reps, reps)], dayAt(0))

export type Ending = 'won' | 'lost' | 'dodged'

export interface Night {
  reps: number
  /** Gym SR the set moved, from the app's own ladder. */
  sr: number
  before: GymRank
  after: GymRank
  /** Every line of the SR, as the app itemises it. */
  parts: ReadonlyArray<{ label: string; sr: number }>
}

/** The history every ending starts from: twelve good days, so the visitor isn't in placements. */
const NIGHT_DAYS = 12
const nightBase = daysOf(NIGHT_DAYS)
const nightAt = dayAt(NIGHT_DAYS) + 9 * 3_600_000

export function night(ending: Ending): Night {
  const lost = ending !== 'won'
  const reps = lost ? DEFAULT_RESULT_REPS.loss : DEFAULT_RESULT_REPS.win
  const r = set(nightAt, 'push_up', reps, ending === 'dodged' ? 0 : reps, { matches: [{ at: nightAt - 60_000, result: lost ? 'loss' : 'win', note: 'end screen' }] })
  r.move = ending === 'dodged'
    ? { ...r.move, override: { at: nightAt, reason: 'other', choice: 'skip', selfReported: null, note: 'skipped' } }
    : { ...r.move, clean: { missed: 0, head: reps, tail: reps, best: reps } }
  const before = gymRank(nightBase, nightAt - 1, DEFAULT_DAILY_QUOTA)
  const after = gymRank([...nightBase, r], nightAt, DEFAULT_DAILY_QUOTA)
  const e = after.events.at(-1)!
  return { reps, sr: e.delta, before, after, parts: e.parts }
}

/** The stream widget's state at one moment of that night, in the shape the app sends it. */
export function widgetState(n: Night, at: 'owed' | 'moving' | 'done', count: number, now: number): WidgetState {
  const progress = progressState(nightBase, nightAt)
  const f = fighterState(nightBase, nightAt)
  const rank = at === 'done' ? n.after : n.before
  const lost = n.reps === DEFAULT_RESULT_REPS.loss
  return {
    phase: at === 'moving' ? 'move' : 'idle', count, target: n.reps, unit: 'push-ups', exercise: 'Push-ups', focusRemainingMs: null, focusTotalMs: null,
    level: progress.level, xpIntoLevel: progress.xpIntoLevel, xpForNextLevel: progress.xpForNextLevel, streak: progress.streak,
    quotaReps: count, quota: DEFAULT_DAILY_QUOTA,
    fighter: { legs: f.muscles.legs.growth, arms: f.muscles.arms.growth, chest: f.muscles.chest.growth, core: f.muscles.core.growth },
    challenge: null, gymRank: { name: formatGymRank(rank), step: Math.floor(rank.sr / DIVISION_SR), sr: rank.sr },
    owed: at === 'owed' ? { reps: n.reps, unit: 'push-ups', since: now, snoozes: 0, lost } : null,
    lastSet: at === 'done' ? { id: 'tonight', reps: count, sr: n.sr, flawless: count > 0, skipped: count === 0 } : null,
    clean: count
  }
}
