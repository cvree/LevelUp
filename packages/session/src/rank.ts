import { z } from 'zod'
import type { SessionRecord } from './schemas'

/**
 * Rank-linked goals for Overwatch: "Gym rat to Grandmaster". Your real competitive rank climbs one lane of a season
 * track, your camera-counted reps climb the other, and each rung's gear is only worn when both lanes reach it. Pure:
 * the rank readings come from the main process (your public Blizzard profile, opt-in) or from you typing it in, and
 * every reading says which. Reading rank never touches the game, so anti-cheat has nothing to see.
 */

export const OW_TIERS = ['bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'grandmaster', 'champion'] as const
export type OwTier = typeof OW_TIERS[number]
export const OW_ROLES = ['tank', 'damage', 'support', 'open'] as const
export type OwRole = typeof OW_ROLES[number]
export type OwPlatform = 'pc' | 'console'

export const TIER_NAME: Readonly<Record<OwTier, string>> = {
  bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum', emerald: 'Emerald',
  diamond: 'Diamond', master: 'Master', grandmaster: 'Grandmaster', champion: 'Champion'
}
export const ROLE_NAME: Readonly<Record<OwRole, string>> = { tank: 'Tank', damage: 'Damage', support: 'Support', open: 'Open queue' }

export const RankReadingSchema = z.object({
  at: z.number(),
  role: z.enum(OW_ROLES),
  tier: z.enum(OW_TIERS),
  /** Overwatch divisions run 5 (lowest) to 1 (highest). */
  division: z.number().int().min(1).max(5),
  /** "profile": read from your public Blizzard career profile. "manual": you typed it in. Always shown. */
  source: z.enum(['profile', 'manual'])
})
export type RankReading = z.infer<typeof RankReadingSchema>

export const PastSeasonSchema = z.object({
  number: z.number().int().nullable(),
  startedAt: z.number(),
  endedAt: z.number(),
  peak: RankReadingSchema.nullable(),
  reps: z.number().int().min(0),
  worn: z.number().int().min(0)
})
export type PastSeason = z.infer<typeof PastSeasonSchema>

export const RankFileSchema = z.object({
  version: z.literal(1),
  /** The current LevelUp season. `number` is Overwatch's competitive season when the profile told us. */
  season: z.object({ number: z.number().int().nullable(), startedAt: z.number() }),
  readings: z.array(RankReadingSchema).max(500),
  pastSeasons: z.array(PastSeasonSchema).max(40),
  /** Last profile check and how it went, so the screen can say "checked 5 min ago" or why it failed. */
  lastCheck: z.object({ at: z.number(), outcome: z.enum(['ok', 'not_found', 'no_ranks', 'error']) }).nullable()
})
export type RankFile = z.infer<typeof RankFileSchema>

/** Your first track also counts the reps of the last two weeks, so the work you already did shows up on day one. */
export const FIRST_SEASON_LOOKBACK_DAYS = 14

export function emptyRankFile(now: number): RankFile {
  const d = new Date(now)
  const startedAt = new Date(d.getFullYear(), d.getMonth(), d.getDate() - FIRST_SEASON_LOOKBACK_DAYS).getTime()
  return { version: 1, season: { number: null, startedAt }, readings: [], pastSeasons: [], lastCheck: null }
}

/** 0 (Bronze 5) to 44 (Champion 1): one step per division. */
export function rankValue(r: { tier: OwTier; division: number }): number {
  return OW_TIERS.indexOf(r.tier) * 5 + (5 - r.division)
}

export function formatRank(r: { tier: OwTier; division: number }): string {
  return `${TIER_NAME[r.tier]} ${r.division}`
}

/** "Name#1234" or "Name-1234" (with any spacing) to the profile form "Name-1234", or null when it isn't a BattleTag. */
export function parseBattleTag(input: string): string | null {
  const m = /^\s*([\p{L}][\p{L}\p{N}]{2,11})\s*[#-]\s*(\d{4,6})\s*$/u.exec(input)
  return m ? `${m[1]}-${m[2]}` : null
}

// ---------------------------------------------------------------- reading the career profile page

export interface ProfileRanks {
  /** Rank per role, per platform; a role with no rank this season is missing. */
  pc: Partial<Record<OwRole, { tier: OwTier; division: number }>>
  console: Partial<Record<OwRole, { tier: OwTier; division: number }>>
  /** The latest competitive season the profile shows, when it says. */
  season: number | null
}

const TIER_ALIASES: Readonly<Record<string, OwTier>> = { ultimate: 'champion', champion: 'champion' }
const ROLE_ALIASES: Readonly<Record<string, OwRole>> = { tank: 'tank', offense: 'damage', damage: 'damage', support: 'support', open: 'open' }

function tierFrom(url: string): OwTier | null {
  // ".../rank/Rank_DiamondTier.<hash>.png", ".../GrandmasterTier-3-e55e.png", "#goldtier"
  const file = url.split('/').pop() ?? ''
  const m = /(?:^|_|#)([a-z]+?)tier/i.exec(file)
  if (!m) return null
  const name = m[1]!.toLowerCase()
  return TIER_ALIASES[name] ?? ((OW_TIERS as readonly string[]).includes(name) ? (name as OwTier) : null)
}

function divisionFrom(url: string): number | null {
  const m = /TierDivision_(\d)/i.exec(url.split('/').pop() ?? '')
  const d = m ? Number(m[1]) : NaN
  return d >= 1 && d <= 5 ? d : null
}

function roleFrom(url: string): OwRole | null {
  const file = (url.split('/').pop() ?? '').toLowerCase()
  const m = /^([a-z]+)/.exec(file)
  return m ? (ROLE_ALIASES[m[1]!] ?? null) : null
}

/**
 * Reads the ranks out of an Overwatch career profile page (text only; no DOM, so it stays pure and testable). The page
 * lists, per platform, a role wrapper with a role icon and two rank images: the tier and the division. A private
 * profile, or a player with no rank this season, has no role wrappers: every role comes back missing.
 */
export function parseCareerRanks(html: string): ProfileRanks {
  const out: ProfileRanks = { pc: {}, console: {}, season: null }
  const season = /data-latestherostatrankseasonow2="(\d+)"/.exec(html)
  if (season) out.season = Number(season[1])
  const wrapper = /<div class="([^"]*)Profile-playerSummary--rankWrapper[^"]*"[^>]*>/g
  const starts: Array<{ at: number; platform: OwPlatform | null }> = []
  for (let m = wrapper.exec(html); m; m = wrapper.exec(html)) {
    const cls = m[1] ?? ''
    starts.push({ at: m.index + m[0].length, platform: cls.includes('mouseKeyboard-view') ? 'pc' : cls.includes('controller-view') ? 'console' : null })
  }
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i]!
    if (!s.platform) continue
    const end = i + 1 < starts.length ? starts[i + 1]!.at : Math.min(html.length, s.at + 20_000)
    const block = html.slice(s.at, end)
    for (const chunk of block.split('Profile-playerSummary--roleWrapper').slice(1)) {
      const urls = [...chunk.matchAll(/(?:src|xlink:href|href)="([^"]+)"/g)].map((x) => x[1]!)
      const roleUrl = urls.find((u) => /\/role\//i.test(u)) ?? urls[0]
      const role = roleUrl ? roleFrom(roleUrl) : null
      const tier = urls.map(tierFrom).find((t) => t !== null) ?? null
      const division = urls.map(divisionFrom).find((d) => d !== null) ?? null
      if (role && tier && division) out[s.platform][role] = { tier, division }
    }
  }
  return out
}

// ---------------------------------------------------------------- the season track

/** Gear for each rung. Drawn on the fighter in the rank's own metal. */
export type RankGear = 'sweatbands' | 'chain' | 'kicks' | 'pads' | 'visor' | 'gauntlets' | 'cape' | 'crown' | 'belt'

/**
 * One rung per Overwatch tier. `reps` is camera-counted reps this season (any exercise). Tuned on the default quota of
 * 30 a day: Grandmaster asks for about that every day of a nine-week season, Champion a bit more.
 */
export const SEASON_RUNGS: ReadonlyArray<{ tier: OwTier; gear: RankGear; name: string; reps: number }> = [
  { tier: 'bronze', gear: 'sweatbands', name: 'Bronze sweatbands', reps: 25 },
  { tier: 'silver', gear: 'chain', name: 'Silver chain', reps: 100 },
  { tier: 'gold', gear: 'kicks', name: 'Gold kicks', reps: 250 },
  { tier: 'platinum', gear: 'pads', name: 'Platinum shoulder pads', reps: 450 },
  { tier: 'emerald', gear: 'visor', name: 'Emerald visor', reps: 700 },
  { tier: 'diamond', gear: 'gauntlets', name: 'Diamond gauntlets', reps: 1000 },
  { tier: 'master', gear: 'cape', name: "Master's cape", reps: 1400 },
  { tier: 'grandmaster', gear: 'crown', name: 'Grandmaster crown', reps: 1900 },
  { tier: 'champion', gear: 'belt', name: 'Champion belt', reps: 2500 }
]

/** Which role the track follows: your best rank across roles, or one role. */
export type RankFocus = 'best' | OwRole

/** Camera-counted reps since `since`. Corrections, self-reported reps and overrides add nothing, as everywhere. */
export function seasonReps(records: readonly SessionRecord[], since: number): number {
  let n = 0
  for (const r of records) if (r.completedAt >= since) n += r.move.cameraCounted
  return n
}

export function seasonReadings(file: RankFile, focus: RankFocus): RankReading[] {
  return file.readings.filter((r) => r.at >= file.season.startedAt && (focus === 'best' || r.role === focus))
}

/** Highest reading this season (latest wins a tie), or null. */
export function peakReading(readings: readonly RankReading[]): RankReading | null {
  let best: RankReading | null = null
  for (const r of readings) if (!best || rankValue(r) >= rankValue(best)) best = r
  return best
}

/** The most recent reading per role, newest first. */
export function latestByRole(readings: readonly RankReading[]): RankReading[] {
  const seen = new Map<OwRole, RankReading>()
  for (const r of [...readings].sort((a, b) => b.at - a.at)) if (!seen.has(r.role)) seen.set(r.role, r)
  return [...seen.values()]
}

export interface Rung {
  tier: OwTier
  gear: RankGear
  name: string
  reps: number
  /** Your peak rank this season is at least this tier. */
  rankReached: boolean
  /** Your season reps are at least `reps`. */
  gymReached: boolean
  /** Both: the fighter wears it. */
  worn: boolean
}

export interface SeasonTrack {
  rungs: Rung[]
  peak: RankReading | null
  reps: number
  worn: RankGear[]
  /** Index of the highest rung each lane reached, -1 for none. */
  rankRung: number
  gymRung: number
  goal: OwTier
}

export function seasonTrack(file: RankFile, records: readonly SessionRecord[], focus: RankFocus, goal: OwTier): SeasonTrack {
  const peak = peakReading(seasonReadings(file, focus))
  const reps = seasonReps(records, file.season.startedAt)
  const peakTier = peak ? OW_TIERS.indexOf(peak.tier) : -1
  const rungs = SEASON_RUNGS.map((r, i) => {
    const rankReached = peakTier >= i
    const gymReached = reps >= r.reps
    return { ...r, rankReached, gymReached, worn: rankReached && gymReached }
  })
  const last = (f: (r: Rung) => boolean): number => rungs.reduce((acc, r, i) => (f(r) ? i : acc), -1)
  return { rungs, peak, reps, worn: rungs.filter((r) => r.worn).map((r) => r.gear), rankRung: last((r) => r.rankReached), gymRung: last((r) => r.gymReached), goal }
}

/**
 * The one line that makes the track a game: which lane is behind and by how much. Encouraging, never scolding:
 * it always says what to do next.
 */
export function trackLine(t: SeasonTrack, unit = 'reps'): string {
  if (!t.peak) return 'Add your rank to start the climb. Your reps this season already count.'
  const next = t.rungs.find((r) => !r.worn)
  if (!next) return 'Champion in game and in the gym. Every piece of gear is yours this season.'
  if (next.rankReached && !next.gymReached) {
    const tierName = TIER_NAME[t.rungs[t.rankRung]!.tier]
    const body = t.gymRung >= 0 ? TIER_NAME[t.rungs[t.gymRung]!.tier] : 'gym rat'
    return `Your rank says ${tierName}. Your body says ${body}. ${next.reps - t.reps} more ${unit} to wear the ${next.name.toLowerCase()}.`
  }
  if (!next.rankReached && next.gymReached) {
    const ready = t.rungs[t.gymRung]!
    return `Your body is ${TIER_NAME[ready.tier]}-ready. Climb to ${TIER_NAME[next.tier]} to wear the ${next.name.toLowerCase()}.`
  }
  return `Next: ${next.name.toLowerCase()}. Reach ${TIER_NAME[next.tier]} and ${next.reps} season ${unit} (${Math.max(0, next.reps - t.reps)} to go).`
}

/** Gear `after` wears that `before` didn't: the moment worth celebrating. */
export function newRankGear(before: SeasonTrack, after: SeasonTrack): string[] {
  const had = new Set(before.worn)
  return after.rungs.filter((r) => r.worn && !had.has(r.gear)).map((r) => r.name)
}

export type RankChange = { kind: 'first' | 'promoted' | 'tier_up' | 'same' | 'down'; from: RankReading | null; to: RankReading }

/** How a new reading compares with the last one for the same role. */
export function rankChange(previous: readonly RankReading[], next: RankReading): RankChange {
  const from = [...previous].filter((r) => r.role === next.role).sort((a, b) => b.at - a.at)[0] ?? null
  if (!from) return { kind: 'first', from, to: next }
  const d = rankValue(next) - rankValue(from)
  if (d === 0) return { kind: 'same', from, to: next }
  if (d < 0) return { kind: 'down', from, to: next }
  return { kind: next.tier !== from.tier ? 'tier_up' : 'promoted', from, to: next }
}

/** Adds readings, skipping one identical to that role's latest so the file only grows on change. */
export function addReadings(file: RankFile, readings: readonly RankReading[]): { file: RankFile; changes: RankChange[] } {
  const changes: RankChange[] = []
  let all = file.readings
  for (const r of readings) {
    const c = rankChange(all, r)
    if (c.kind === 'same' && r.source === c.from?.source) continue
    changes.push(c)
    all = [...all, r]
  }
  return { file: { ...file, readings: all.slice(-500) }, changes }
}

/** Closes the current season into `pastSeasons` and starts a fresh one. History and reps stay in history.json. */
export function startSeason(file: RankFile, records: readonly SessionRecord[], now: number, number: number | null, focus: RankFocus = 'best'): RankFile {
  const t = seasonTrack(file, records, focus, 'grandmaster')
  const past: PastSeason = { number: file.season.number, startedAt: file.season.startedAt, endedAt: now, peak: t.peak, reps: t.reps, worn: t.worn.length }
  const keep = t.peak || t.reps > 0 ? [...file.pastSeasons, past].slice(-40) : file.pastSeasons
  return { ...file, season: { number, startedAt: now }, pastSeasons: keep }
}

/** The profile's season moved on: a new Overwatch season started, so a new LevelUp season does too. */
export function seasonRolledOver(file: RankFile, profileSeason: number | null): boolean {
  return profileSeason !== null && file.season.number !== null && profileSeason > file.season.number
}

/** Readings from one profile read, for the chosen platform. */
export function profileReadings(p: ProfileRanks, platform: OwPlatform, at: number): RankReading[] {
  return OW_ROLES.flatMap((role) => {
    const r = p[platform][role]
    return r ? [{ at, role, tier: r.tier, division: r.division, source: 'profile' as const }] : []
  })
}

/** Automatic profile checks: at most one every 20 minutes, and one every 6 hours when nothing prompts it. */
export const PROFILE_MIN_GAP_MS = 20 * 60_000
export const PROFILE_IDLE_GAP_MS = 6 * 3_600_000

export function profileCheckDue(lastAt: number | null, now: number, reason: 'start' | 'match' | 'manual'): boolean {
  if (reason === 'manual') return lastAt === null || now - lastAt >= 30_000
  if (lastAt === null) return true
  return now - lastAt >= (reason === 'match' ? PROFILE_MIN_GAP_MS : PROFILE_IDLE_GAP_MS)
}
