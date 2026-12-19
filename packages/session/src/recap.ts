import type { SessionRecord } from './schemas'
import { fighterState, newParts, type FighterState } from './fighter'
import { progressState, type ProgressState } from './progress'
import { localDayKey } from './stats'

/**
 * The weekly recap clip: a 10-second vertical video of your week (fighter glow-up, stats, a verdict) for TikTok,
 * Shorts and Reels. Pure: this file decides what the clip says and when each beat lands; the renderer only
 * draws frames and synthesizes the sounds. Text and the fighter only: a clip never holds a camera frame.
 * The full plan (why each beat exists) is in docs/design/weekly-recap.md.
 */

export const RECAP_SECONDS = 10
export const RECAP_FPS = 30
export const RECAP_W = 1080
export const RECAP_H = 1920
/** 120 BPM: a beat every half second, so 10 s is exactly five bars and the loop lands back on the downbeat. */
export const RECAP_BPM = 120
export const RECAP_BEAT = 60 / RECAP_BPM

export type RecapScene = 'hook' | 'glowup' | 'stats' | 'verdict' | 'outro'

/** Every scene starts on a beat. The outro ends on the hook's own frame, so the clip loops seamlessly. */
export const RECAP_SCENES: ReadonlyArray<{ scene: RecapScene; start: number; end: number }> = [
  { scene: 'hook', start: 0, end: 1.5 },
  { scene: 'glowup', start: 1.5, end: 4.5 },
  { scene: 'stats', start: 4.5, end: 7.5 },
  { scene: 'verdict', start: 7.5, end: 9 },
  { scene: 'outro', start: 9, end: RECAP_SECONDS }
]

/** Which scene plays at `t` seconds, and how far through it we are (0..1). Clamped to the clip. */
export function sceneAt(t: number): { scene: RecapScene; local: number; since: number } {
  const time = Math.min(RECAP_SECONDS - 1e-6, Math.max(0, t))
  const s = RECAP_SCENES.find((x) => time >= x.start && time < x.end) ?? RECAP_SCENES[RECAP_SCENES.length - 1]!
  return { scene: s.scene, local: (time - s.start) / (s.end - s.start), since: time - s.start }
}

export type RecapArc = 'empty' | 'origin' | 'perfect' | 'level_up' | 'comeback' | 'soft' | 'grind'

export interface RecapDay { key: string; label: string; reps: number; met: boolean; isToday: boolean }
export interface RecapStat { value: string; label: string }

export interface WeeklyRecap {
  /** ISO week number, e.g. 51. */
  week: number
  /** "Dec 12 – Dec 18" */
  range: string
  /** The line at the top of the first frame: the scroll-stopper. Shown again on the last frame, for the loop. */
  hook: string
  /** Camera-counted reps in the last 7 days (the hook number). Corrections and overrides never count. */
  reps: number
  focusMinutes: number
  readyChecks: number
  quotaDays: number
  streak: number
  wins: number
  losses: number
  xpGained: number
  levelBefore: number
  levelAfter: number
  days: RecapDay[]
  bestDay: RecapDay | null
  before: FighterState
  after: FighterState
  /** Body parts that appeared this week, e.g. ["Forearms"]. */
  newParts: string[]
  /** Exactly three stat slams for the stats scene. */
  stats: [RecapStat, RecapStat, RecapStat]
  arc: RecapArc
  /** The spray-painted verdict (letters only, the Street font can't do numbers) and one line under it. */
  verdict: { tag: string; line: string }
  /** A ready-to-paste post caption. */
  caption: string
}

const DAY = 86_400_000
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** ISO-8601 week number of a local date. */
export function isoWeek(t: number): number {
  const d = new Date(t)
  const day = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dow = day.getUTCDay() || 7
  day.setUTCDate(day.getUTCDate() + 4 - dow)
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1)
  return Math.ceil(((day.getTime() - yearStart) / DAY + 1) / 7)
}

function startOfLocalDay(t: number): number {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

function missedSet(p: ProgressState): Set<string> {
  return new Set(p.days.filter((d) => d.missed && !d.frozen).map((d) => d.key))
}

export function formatFocus(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

const HOOKS = [
  "I can't open my game until I do this.",
  'My webcam counts every rep. No cheating.',
  'Week {n} of earning my game time.'
]

/** The recap of the last 7 days (today and the 6 before it), from history alone. */
export function weeklyRecap(records: readonly SessionRecord[], now: number, quota: number): WeeklyRecap {
  const weekStart = startOfLocalDay(now) - 6 * DAY
  const inWeek = records.filter((r) => r.completedAt >= weekStart && r.completedAt <= now)
  const earlier = records.filter((r) => r.completedAt < weekStart)

  const after = progressState(records, now, quota)
  const prior = progressState(earlier, weekStart - 1, quota)
  const fighterAfter = fighterState(records, now, missedSet(after))
  const fighterBefore = fighterState(earlier, weekStart - 1, missedSet(prior))

  const byKey = new Map(after.days.map((d) => [d.key, d]))
  const today = localDayKey(now)
  const days: RecapDay[] = []
  for (let i = 6; i >= 0; i--) {
    const t = startOfLocalDay(now) - i * DAY + 12 * 3_600_000
    const key = localDayKey(t)
    const d = byKey.get(key)
    days.push({ key, label: LETTERS[new Date(t).getDay()]!, reps: d?.reps ?? 0, met: d?.met ?? false, isToday: key === today })
  }
  const weekKeys = new Set(days.map((d) => d.key))
  const xpGained = after.days.filter((d) => weekKeys.has(d.key)).reduce((n, d) => n + d.xpDelta, 0)

  const reps = inWeek.reduce((n, r) => n + r.move.cameraCounted, 0)
  const focusMinutes = Math.floor(inWeek.reduce((n, r) => n + r.focus.measuredMs, 0) / 60_000)
  const readyChecks = inWeek.filter((r) => r.status === 'ready').length
  const quotaDays = days.filter((d) => d.met).length
  const matches = inWeek.flatMap((r) => r.matches)
  const wins = matches.filter((m) => m.result === 'win').length
  const losses = matches.filter((m) => m.result === 'loss').length
  const best = days.reduce<RecapDay | null>((b, d) => (d.reps > 0 && (!b || d.reps > b.reps) ? d : b), null)

  const levelBefore = prior.level
  const levelAfter = after.level
  const parts = newParts(fighterBefore, fighterAfter)
  const effective = (f: FighterState): number => f.muscles.legs.effectiveReps + f.muscles.arms.effectiveReps + f.muscles.chest.effectiveReps + f.muscles.core.effectiveReps

  let arc: RecapArc
  if (reps === 0 && focusMinutes === 0) arc = 'empty'
  else if (earlier.length === 0) arc = 'origin'
  else if (quotaDays === 7) arc = 'perfect'
  else if (fighterBefore.faded && reps > 0 && (quotaDays >= 2 || effective(fighterAfter) > effective(fighterBefore))) arc = 'comeback'
  else if (levelAfter > levelBefore) arc = 'level_up'
  else if (quotaDays <= 2 && fighterAfter.faded) arc = 'soft'
  else arc = 'grind'

  const week = isoWeek(now)
  const verdict: Record<RecapArc, { tag: string; line: string }> = {
    empty: { tag: 'REST WEEK', line: 'Zero reps. Your fighter is waiting.' },
    origin: { tag: 'DAY ONE', line: 'Origin story. The grind starts here.' },
    perfect: { tag: 'PERFECT WEEK', line: 'Quota hit all seven days.' },
    level_up: { tag: 'LEVEL UP', line: `LV ${levelBefore} to LV ${levelAfter} this week.` },
    comeback: { tag: 'COMEBACK', line: 'Went soft. Came back swinging.' },
    soft: { tag: 'WENT SOFT', line: 'Next week is the revenge arc.' },
    grind: { tag: 'LOCKED IN', line: `${quotaDays} of 7 quota days. Still climbing.` }
  }

  const hook = arc === 'empty'
    ? `Week ${week}: my fighter is begging.`
    : arc === 'soft' ? 'My fighter went soft. Watch this.' : HOOKS[week % HOOKS.length]!.replace('{n}', String(week))

  const candidates: Array<RecapStat | null> = [
    { value: `${quotaDays}/7`, label: 'Quota days' },
    { value: formatFocus(focusMinutes), label: 'Focused' },
    wins + losses > 0 ? { value: `${wins}-${losses}`, label: 'Wins-losses' } : null,
    after.streak > 0 ? { value: `${after.streak}d`, label: 'Streak' } : null,
    { value: `${xpGained >= 0 ? '+' : ''}${xpGained}`, label: 'XP this week' },
    { value: String(readyChecks), label: 'Ready checks' }
  ]
  const picked = candidates.filter((c): c is RecapStat => c !== null).slice(0, 3) as [RecapStat, RecapStat, RecapStat]

  const first = new Date(weekStart)
  const last = new Date(now)
  const range = `${MONTHS[first.getMonth()]} ${first.getDate()} – ${MONTHS[last.getMonth()]} ${last.getDate()}`
  const caption = `Week ${week}: ${reps} camera-counted reps${after.streak > 1 ? `, ${after.streak}-day streak` : ''}. ` +
    'My game stays locked until I do my set. #levelup #gaming #fitness #gymtok'

  return {
    week, range, hook, reps, focusMinutes, readyChecks, quotaDays, streak: after.streak, wins, losses, xpGained,
    levelBefore, levelAfter, days, bestDay: best, before: fighterBefore, after: fighterAfter, newParts: parts.slice(0, 3),
    stats: picked, arc, verdict: verdict[arc], caption
  }
}

// ------------------------------------------------------------------------------------------------ sound cues

export type RecapSound = 'kick' | 'snare' | 'hat' | 'bass' | 'tick' | 'riser' | 'impact' | 'sparkle' | 'spray' | 'whoosh'
export interface RecapCue { t: number; sound: RecapSound; /** seconds, for sounds that last */ dur?: number; /** semitones from A2, for bass */ note?: number }

/** Bass root per bar: A, A, F, G, A. Resolves on the last bar so the loop feels like it starts over. */
const BASS = [0, 0, -4, -2, 0]

/**
 * When every sound lands. The hook has no kick (tension: hats and the count's ticks), the beat drops with the
 * glow-up, stats slam on the beat, the verdict gets a spray hiss. Everything sits on a 1/8-beat grid.
 */
export function recapCues(recap: Pick<WeeklyRecap, 'newParts' | 'days'>): RecapCue[] {
  const cues: RecapCue[] = []
  const bars = RECAP_SECONDS / (RECAP_BEAT * 4)
  for (let bar = 0; bar < bars; bar++) cues.push({ t: bar * RECAP_BEAT * 4, sound: 'bass', dur: RECAP_BEAT * 4, note: BASS[bar % BASS.length]! })
  for (let t = RECAP_BEAT / 2; t < RECAP_SECONDS; t += RECAP_BEAT) cues.push({ t, sound: 'hat' })
  for (let t = 1.5; t < RECAP_SECONDS; t += RECAP_BEAT) {
    cues.push({ t, sound: 'kick' })
    if (Math.round(t / RECAP_BEAT) % 2 === 1) cues.push({ t, sound: 'snare' })
  }
  // Hook: the count ticks up, then lands.
  for (let i = 0; i < 8; i++) cues.push({ t: i * 0.125, sound: 'tick' })
  cues.push({ t: 1, sound: 'impact' })
  // Glow-up: whoosh in, riser into the transformation, sparkle per new part.
  cues.push({ t: 1.5, sound: 'whoosh' }, { t: 1.5, sound: 'riser', dur: 1.5 }, { t: 3, sound: 'impact' })
  recap.newParts.slice(0, 3).forEach((_, i) => cues.push({ t: 3 + i * RECAP_BEAT, sound: 'sparkle' }))
  // Stats: one tick per day bar, then three slams on the beat.
  cues.push({ t: 4.5, sound: 'whoosh' })
  recap.days.forEach((_, i) => cues.push({ t: 4.5 + i * 0.125, sound: 'tick' }))
  for (const t of [5.5, 6, 6.5]) cues.push({ t, sound: 'impact' })
  // Verdict: the can hisses as the tag goes up.
  cues.push({ t: 7.5, sound: 'whoosh' }, { t: 7.5, sound: 'spray', dur: 0.5 }, { t: 8, sound: 'impact' })
  cues.push({ t: 9, sound: 'sparkle' })
  return cues.sort((a, b) => a.t - b.t)
}

/** Where the recap stands in each scene: helpers the renderer and tests share. */
export function easeOutBack(x: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  const k = Math.min(1, Math.max(0, x)) - 1
  return 1 + c3 * k * k * k + c1 * k * k
}

export function easeOutCubic(x: number): number {
  const k = 1 - Math.min(1, Math.max(0, x))
  return 1 - k * k * k
}

/** The hook number while it counts up: 0 at t=0, the full value from t=1 (with an ease, so it slows into the slam). */
export function hookCount(value: number, t: number): number {
  return Math.round(value * easeOutCubic(t / 1))
}
