import { z } from 'zod'
import type { SessionRecord } from './schemas'
import { fighterState, newParts, type FighterState } from './fighter'
import { progressState, type ProgressState } from './progress'
import { isoWeek, type RecapCue, type RecapStat } from './recap'
import { localDayKey } from './stats'

/**
 * Highlight videos: while the switch is on, LevelUp films the last reps of each finished set, then cuts them into one
 * vertical video when the week ends and another when the month ends. Pure: this file decides which clips are kept,
 * which video is due, what it says and when everything lands. See docs/design/highlight-videos.md.
 */

/** How many reps before the end of the set the filming starts. */
export const FILM_LAST_REPS = 3
/** A clip that runs longer than this starts over: someone is resting, and only the finish matters. */
export const MAX_FILM_SECONDS = 25

export const HighlightClipSchema = z.object({
  id: z.string().regex(/^\d{13}$/),
  /** When the set finished (epoch ms). */
  at: z.number().int().positive(),
  sessionId: z.string().max(64),
  exerciseId: z.string().max(40),
  reps: z.number().int().min(1).max(1000),
  /** The match this set answered, if any. */
  result: z.enum(['win', 'loss', 'draw']).nullable(),
  flawless: z.boolean(),
  /** Seconds into the clip at which each filmed rep counted. The last one is the finish. */
  hits: z.array(z.number().min(0).max(60)).min(1).max(20),
  seconds: z.number().min(0.2).max(60),
  /** Where the body is, across and down the picture (0 to 1), so a crop keeps it in view. */
  focus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
})
export type HighlightClip = z.infer<typeof HighlightClipSchema>

// ------------------------------------------------------------------------------------------------ weeks and months

export type PeriodKind = 'week' | 'month'
export interface Period {
  kind: PeriodKind
  /** "week-2026-12-21" (its Monday) or "month-2026-12". */
  key: string
  start: number
  /** The first moment after it. */
  end: number
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** The Monday-to-Sunday week, or calendar month, that `t` falls in. Local time, so clock changes don't shift it. */
export function periodAt(kind: PeriodKind, t: number): Period {
  const d = new Date(t)
  if (kind === 'month') {
    return {
      kind, key: `month-${d.getFullYear()}-${pad(d.getMonth() + 1)}`,
      start: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), end: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
    }
  }
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
  return {
    kind, key: `week-${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`,
    start: monday.getTime(), end: new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7).getTime()
  }
}

export const inPeriod = (p: Period, t: number): boolean => t >= p.start && t < p.end

/** Finished weeks and months that have footage and no video yet, oldest first (the week before the month). */
export function duePeriods(clips: readonly HighlightClip[], made: readonly string[], now: number): Period[] {
  const due = new Map<string, Period>()
  for (const c of clips) {
    for (const kind of ['week', 'month'] as const) {
      const p = periodAt(kind, c.at)
      if (p.end <= now && !made.includes(p.key)) due.set(p.key, p)
    }
  }
  return [...due.values()].sort((a, b) => a.end - b.end || (a.kind === 'week' ? -1 : 1))
}

// ------------------------------------------------------------------------------------------------ picking clips

export const MAX_CLIPS: Record<PeriodKind, number> = { week: 8, month: 12 }
/** After its week's video, a clip only stays if the month may still want it. */
const KEEP_PER_WEEK = 4
/** Footage nobody made a video from (the PC was off, or the switch was) goes after this long. */
const STALE_MS = 45 * 86_400_000

/** What makes a clip worth showing: a paid-off loss, a flawless set, a big one. */
function score(c: HighlightClip): number {
  return (c.flawless ? 3 : 0) + (c.result === 'loss' ? 2 : c.result === 'win' ? 1 : 0) + Math.min(3, c.reps / 15)
}

/** The best `max` clips, spread over as many days as possible, in the order they happened. */
export function pickClips(clips: readonly HighlightClip[], max: number): HighlightClip[] {
  const byDay = new Map<string, HighlightClip[]>()
  for (const c of [...clips].sort((a, b) => score(b) - score(a) || a.at - b.at)) {
    const key = localDayKey(c.at)
    byDay.set(key, [...(byDay.get(key) ?? []), c])
  }
  const picked: HighlightClip[] = []
  // Everyone's best first, then everyone's second best, and so on.
  for (let round = 0; picked.length < max; round++) {
    const row = [...byDay.values()].flatMap((d) => d.slice(round, round + 1)).sort((a, b) => score(b) - score(a) || a.at - b.at)
    if (row.length === 0) break
    picked.push(...row.slice(0, max - picked.length))
  }
  return picked.sort((a, b) => a.at - b.at)
}

/** The clips still needed for a video to come. Everything else can be deleted. */
export function clipsToKeep(clips: readonly HighlightClip[], made: readonly string[], now: number): HighlightClip[] {
  const fresh = clips.filter((c) => now - c.at < STALE_MS)
  const keep = new Set<string>()
  const weeks = new Map<string, HighlightClip[]>()
  for (const c of fresh) {
    const week = periodAt('week', c.at).key
    if (!made.includes(week)) keep.add(c.id)
    else if (!made.includes(periodAt('month', c.at).key)) weeks.set(week, [...(weeks.get(week) ?? []), c])
  }
  for (const w of weeks.values()) for (const c of pickClips(w, KEEP_PER_WEEK)) keep.add(c.id)
  return clips.filter((c) => keep.has(c.id))
}

// ------------------------------------------------------------------------------------------------ what it says

export interface HighlightStory {
  /** "Week 52" or "December". */
  title: string
  range: string
  reps: number
  sets: number
  levelBefore: number
  levelAfter: number
  before: FighterState
  after: FighterState
  newParts: string[]
  stats: [RecapStat, RecapStat, RecapStat]
  /** Letters only: the spray font has no good numbers. */
  tag: string
  line: string
  caption: string
}

const DAY = 86_400_000
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const missed = (p: ProgressState): Set<string> => new Set(p.days.filter((d) => d.missed && !d.frozen).map((d) => d.key))

/** The words and numbers of a video, from history alone. Camera-counted reps only, like everywhere else. */
export function highlightStory(records: readonly SessionRecord[], period: Period, now: number, quota: number): HighlightStory {
  const until = Math.min(now, period.end - 1)
  const upTo = records.filter((r) => r.completedAt <= until)
  const mine = upTo.filter((r) => r.completedAt >= period.start)
  const earlier = upTo.filter((r) => r.completedAt < period.start)
  const after = progressState(upTo, until, quota)
  const prior = progressState(earlier, period.start - 1, quota)
  const fighterAfter = fighterState(upTo, until, missed(after))
  const fighterBefore = fighterState(earlier, period.start - 1, missed(prior))

  const reps = mine.reduce((n, r) => n + r.move.cameraCounted, 0)
  const sets = mine.filter((r) => r.status === 'ready' && r.move.cameraCounted > 0).length
  const firstKey = localDayKey(period.start)
  const quotaDays = after.days.filter((d) => d.key >= firstKey && d.met).length
  const daysSoFar = Math.max(1, Math.round((startOfDay(until) - period.start) / DAY) + 1)
  const paid = mine.filter((r) => r.move.cameraCounted >= r.move.target && r.matches[0]?.result === 'loss').length

  const week = period.kind === 'week'
  const d = new Date(period.start)
  const title = week ? `Week ${isoWeek(period.start)}` : LONG[d.getMonth()]!
  const last = new Date(until)
  const range = `${SHORT[d.getMonth()]} ${d.getDate()} – ${SHORT[last.getMonth()]} ${last.getDate()}`

  const [tag, line] = earlier.length === 0 ? ['DAY ONE', 'Origin story. The grind starts here.']
    : quotaDays === daysSoFar && daysSoFar > 1 ? [week ? 'PERFECT WEEK' : 'PERFECT MONTH', `Quota hit all ${daysSoFar} days.`]
    : after.level > prior.level ? ['LEVEL UP', `LV ${prior.level} to LV ${after.level}.`]
    : fighterBefore.faded ? ['COMEBACK', 'Went soft. Came back swinging.']
    : paid >= 3 ? ['TILT PAID', `${paid} losses, every one paid in reps.`]
    : ['LOCKED IN', `${sets} set${sets === 1 ? '' : 's'}. Still climbing.`]

  const stats: [RecapStat, RecapStat, RecapStat] = [
    { value: String(sets), label: sets === 1 ? 'Set' : 'Sets' },
    { value: `${quotaDays}/${daysSoFar}`, label: 'Quota days' },
    paid > 0 ? { value: String(paid), label: paid === 1 ? 'Loss paid off' : 'Losses paid off' } : { value: String(after.level), label: 'Level' }
  ]
  return {
    title, range, reps, sets, levelBefore: prior.level, levelAfter: after.level, before: fighterBefore, after: fighterAfter,
    newParts: newParts(fighterBefore, fighterAfter).slice(0, 2), stats, tag: tag!, line: line!,
    caption: `${title}: ${reps} camera-counted reps in ${sets} set${sets === 1 ? '' : 's'}. My game waits until I've done mine. #levelup #gaming #fitness #gymtok`
  }
}

function startOfDay(t: number): number {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

// ------------------------------------------------------------------------------------------------ the cut

/** One clip on the timeline. Its finishing rep lands exactly on a beat, `hitAt`. */
export interface Shot {
  clip: HighlightClip
  start: number
  end: number
  /** Where in the clip playback starts. Below zero: the first frame waits that long, so the rep still lands on the beat. */
  from: number
  hitAt: number
  /** Camera-counted reps shown so far, before and after this shot. */
  before: number
  after: number
}

export interface HighlightCut {
  seconds: number
  shots: Shot[]
  /** Where each part starts. The title runs from 0 to the first shot. */
  at: { growth: number; verdict: number; outro: number }
}

const BEAT = 0.5
const TITLE_S = 2
const GROWTH_S = 2.5
const VERDICT_S = 2.5
const OUTRO_S = 1

/**
 * Lays the clips out on a 120 BPM grid: title, one shot per set, the fighter's growth, the verdict, the outro.
 * A few clips get longer shots, so a quiet week still makes a video.
 */
export function cutHighlights(clips: readonly HighlightClip[]): HighlightCut {
  const len = clips.length <= 3 ? 8 * BEAT : 4 * BEAT
  const lead = clips.length <= 3 ? 5 * BEAT : 2 * BEAT
  let t = TITLE_S
  let count = 0
  const shots = clips.map((clip): Shot => {
    const hit = clip.hits[clip.hits.length - 1]!
    // A clip with less run-up than the shot wants still has its rep land on a beat: the shot is that much shorter.
    const run = Math.min(lead, Math.max(BEAT, Math.floor(Math.min(hit, lead) / BEAT) * BEAT))
    const shot: Shot = { clip, start: t, end: t + run + (len - lead), from: hit - run, hitAt: t + run, before: count, after: count + clip.reps }
    t = shot.end
    count = shot.after
    return shot
  })
  const at = { growth: t, verdict: t + GROWTH_S, outro: t + GROWTH_S + VERDICT_S }
  return { seconds: at.outro + OUTRO_S, shots, at }
}

/** The moments the picture punches and the hits land. */
export function highlightHits(cut: HighlightCut): number[] {
  return [1, ...cut.shots.map((s) => s.hitAt), cut.at.growth + 1, cut.at.verdict + 0.5]
}

const BASS = [0, 0, -4, -2]

/** The beat under the video. Rep hits are LevelUp's own rep sounds, which the renderer adds at each shot's `hitAt`. */
export function highlightCues(cut: HighlightCut): RecapCue[] {
  const cues: RecapCue[] = []
  const bar = 4 * BEAT
  for (let i = 0; i * bar < cut.seconds; i++) cues.push({ t: i * bar, sound: 'bass', dur: Math.min(bar, cut.seconds - i * bar), note: BASS[i % BASS.length]! })
  for (let t = BEAT / 2; t < cut.seconds; t += BEAT) cues.push({ t, sound: 'hat' })
  // No kick under the title: the beat drops with the first shot.
  for (let t = TITLE_S; t < cut.at.outro; t += BEAT) {
    cues.push({ t, sound: 'kick' })
    if (Math.round(t / BEAT) % 2 === 1) cues.push({ t, sound: 'snare' })
  }
  for (let i = 0; i < 8; i++) cues.push({ t: i * 0.125, sound: 'tick' })
  cues.push({ t: 1, sound: 'impact' }, { t: 1, sound: 'riser', dur: 1 })
  for (const s of cut.shots) cues.push({ t: s.start, sound: 'whoosh' }, { t: s.hitAt, sound: 'impact' })
  cues.push({ t: cut.at.growth, sound: 'riser', dur: 1 }, { t: cut.at.growth + 1, sound: 'impact' }, { t: cut.at.growth + 1, sound: 'sparkle' })
  cues.push({ t: cut.at.verdict, sound: 'spray', dur: 0.5 }, { t: cut.at.verdict + 0.5, sound: 'impact' }, { t: cut.at.outro, sound: 'sparkle' })
  return cues.sort((a, b) => a.t - b.t)
}
