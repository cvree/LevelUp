import { z } from 'zod'
import { DEFAULT_CHALLENGE_RULES, DEFAULT_COACH, DEFAULT_RESULT_REPS, DEFAULT_DAILY_QUOTA, DEFAULT_ROUTINE, OW_ROLES, OW_TIERS, RoutineSchema } from '@readyup/session'
import type { HighlightClip } from '@readyup/session'
import type { ChallengeState, ChallengeVerdict, DueReason, FlexShotId, FlexSlot, GameKey, MatchPhase, MatchResult, RankChange, RankFile } from '@readyup/session'

import { DEFAULT_SFX, SfxSchema } from './sounds'

export { IPC } from './channels'


export const GameSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(60),
  /** A shortcut or program on disk, or a launcher link such as steam://rungameid/… */
  kind: z.enum(['file', 'url']),
  target: z.string().min(1).max(1024)
})
export type Game = z.infer<typeof GameSchema>

export const ChallengeRulesSchema = z.object({
  enabled: z.boolean(),
  paused: z.boolean(),
  allowed: z.array(z.string().min(1).max(32)).max(16),
  maxRepsPerChallenge: z.number().int().min(1).max(100),
  maxRepsPerStream: z.number().int().min(1).max(5000),
  viewerCooldownMs: z.number().int().min(0).max(6 * 3_600_000),
  globalCooldownMs: z.number().int().min(0).max(3_600_000),
  maxQueue: z.number().int().min(1).max(20)
})

export const CoachSchema = z.object({
  enabled: z.boolean(),
  /** 1 = a set after every game, 2 = after every other game, 3 = every third. */
  everyGames: z.number().int().min(1).max(3),
  /** 'loss' = a set after every lost match (and every third game anyway). Added inside v4, so it has a default. */
  ringOn: z.enum(['games', 'loss', 'time']).default('games'),
  /** 'time' = a set after this many minutes of play, at the next match end. Added inside v4, so it has a default. */
  playMinutes: z.number().int().min(15).max(180).default(45),
  /**
   * Also ring with no game open (the work loop). Off by default (cv, 2026-12-24). Replaces `workLoop`, which was on by
   * default and saved in every file: an old value is dropped on purpose, so installed copies go quiet too.
   */
  ringWithoutGame: z.boolean().default(false),
  workMinutes: z.number().int().min(15).max(180),
  /** The first work-loop set comes this long after the PC starts. Added inside v4, so it has a default. */
  firstWorkMinutes: z.number().int().min(15).max(180).default(60),
  /**
   * The alarm turns the camera on and the set starts once you're in position, with no key press. null = not asked yet
   * (off, and offered after a set). Added inside v4, so it has a default.
   */
  handsFree: z.boolean().nullable().default(null),
  /** The strict alarm. (Set-done and the rest are `sfx`.) */
  sounds: z.boolean(),
  /** Seconds to see the scoreboard after a match ends before LevelUp comes to the front. Added inside v4, so it has a default. */
  countdownSeconds: z.number().int().min(0).max(30).default(10),
  /** Read the end-of-match banner from a tiny in-memory screen thumbnail (Overwatch 2, Marvel Rivals). Never saved or sent. */
  matchScreen: z.boolean().default(true),
  /** Listen to the PC's own sound for the end-of-match sting it learned. Band loudness in memory only, never recorded. */
  matchSound: z.boolean().default(true),
  /** Loss = more reps: the set after a match follows its end screen (VICTORY / DEFEAT). Added inside v4, so it has a default. */
  resultReps: z.object({ enabled: z.boolean(), win: z.number().int().min(1).max(100), loss: z.number().int().min(1).max(100) }).default({ ...DEFAULT_RESULT_REPS })
})

export const FpsLockSchema = z.object({ overwatch: z.boolean(), fps: z.number().int().min(15).max(30) })

/** Overwatch rank for the season track. Reading the public profile is off by default; typing your rank in always works. */
export const OwRankSchema = z.object({
  /** Read rank from your own public career profile on overwatch.blizzard.com. Off by default. */
  profile: z.boolean(),
  /** "Name-1234". Only ever sent as part of that one profile address. */
  battleTag: z.string().max(40).nullable(),
  platform: z.enum(['pc', 'console']),
  /** Which rank the track follows: your best role, or one role. */
  focus: z.enum(['best', ...OW_ROLES]),
  /** The rung you're chasing this season. */
  goal: z.enum(OW_TIERS)
})
export type OwRankSettings = z.infer<typeof OwRankSchema>
export const DEFAULT_OW_RANK: OwRankSettings = { profile: false, battleTag: null, platform: 'pc', focus: 'best', goal: 'grandmaster' }

const PhoneViewSchema = z.object({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535) })

const CameraChoice = z.object({ deviceId: z.string().max(512), label: z.string().max(512) }).nullable()

/**
 * Highlight videos: film the last reps of each set, then make one video a week and one a month (cv, 2026-12-25).
 * null = not asked yet (off, and offered once on Home).
 */
export const HighlightsSchema = z.object({ enabled: z.boolean().nullable(), look: z.enum(['camera', 'bones']) })
const DEFAULT_HIGHLIGHTS: z.infer<typeof HighlightsSchema> = { enabled: null, look: 'camera' }

export const NewHighlightVideoSchema = z.object({
  /** The period's key, e.g. "week-2026-12-21". */
  key: z.string().regex(/^(week-\d{4}-\d{2}-\d{2}|month-\d{4}-\d{2})$/),
  title: z.string().min(1).max(40),
  range: z.string().max(40),
  caption: z.string().max(400),
  /** Made by hand before the week or month was over: the real one still comes. */
  soFar: z.boolean()
}).strict()
export type NewHighlightVideo = z.infer<typeof NewHighlightVideoSchema>
export interface HighlightVideo extends NewHighlightVideo { id: string; madeAt: number; file: string }
export interface HighlightsView {
  /** This PC can encrypt the clips. Without that, nothing is filmed. */
  available: boolean
  clips: HighlightClip[]
  /** Keys of the weeks and months that have their video. */
  made: string[]
  /** Newest first. Only those still where LevelUp put them. */
  videos: HighlightVideo[]
}

export const SettingsV1Schema = z.object({ version: z.literal(1), camera: CameraChoice, mirror: z.boolean() })

export const SettingsV2Schema = z.object({
  version: z.literal(2),
  camera: CameraChoice,
  mirror: z.boolean(),
  onboarded: z.boolean(),
  routine: RoutineSchema,
  games: z.array(GameSchema).max(20),
  /** Reduced motion: follow Windows, or force on/off. */
  motion: z.enum(['system', 'reduced', 'full']),
  /** Completion sound. Off by default. */
  sound: z.boolean(),
  /** When the camera setup checks last all passed (epoch ms). */
  lastSetupOkAt: z.number().nullable()
})
export const SettingsV3Schema = z.object({
  version: z.literal(3),
  camera: CameraChoice,
  mirror: z.boolean(),
  onboarded: z.boolean(),
  routine: RoutineSchema,
  games: z.array(GameSchema).max(20),
  /** Reduced motion: follow Windows, or force on/off. */
  motion: z.enum(['system', 'reduced', 'full']),
  /** Completion sound. Off by default. */
  sound: z.boolean(),
  /** When the camera setup checks last all passed (epoch ms). */
  lastSetupOkAt: z.number().nullable(),
  /** Camera-counted reps per day (any exercise). Missing it breaks the streak and costs XP. */
  dailyQuota: z.number().int().min(1).max(1000),
  /** Stream widget for Streamlabs/OBS, served on 127.0.0.1 only. Off by default. */
  streamWidget: z.object({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535) }),
  /** Discord Rich Presence through the local Discord app. Off by default. */
  discordPresence: z.boolean()
})

export const SettingsSchema = SettingsV3Schema.omit({ sound: true }).extend({
  version: z.literal(4),
  /** BeReal-style daily body photo, stored encrypted on this PC only. Off by default. `salt` picks the daily time. */
  flexCheck: z.object({ enabled: z.boolean(), salt: z.number().int().min(0).max(2_147_483_647) }),
  /** One Windows notification in the evening if the daily quota isn't done. Off by default. */
  quotaNudge: z.object({ enabled: z.boolean(), hour: z.number().int().min(16).max(22) }),
  /** Twitch viewer challenges. Off by default; needs Twitch sign-in too. Added inside v4 (unreleased), so it has a default. */
  /** Overwatch FPS lock (no admin): cap in its settings file until the set is done. Off by default. */
  fpsLock: FpsLockSchema.default({ overwatch: false, fps: 20 }),
  challenges: ChallengeRulesSchema.default({ ...DEFAULT_CHALLENGE_RULES, allowed: [...DEFAULT_CHALLENGE_RULES.allowed] }),
  /** Start LevelUp (minimized, in the tray) when you sign in to Windows. On by default (cv, 2026-12-17). */
  autoStart: z.boolean().default(true),
  /** Installed games were looked for once and added. The Games editor can look again. */
  gamesScanned: z.boolean().default(false),
  /** Set coach: an alarm and a set after games (never mid-match). On by default (cv). With no game open it stays quiet unless `ringWithoutGame` is on. */
  coach: CoachSchema.default({ ...DEFAULT_COACH }),
  /** Auto-update from GitHub Releases. On by default (cv, 2026-12-18); the switch is in Settings → Updates. */
  autoUpdate: z.boolean().default(true),
  /** Overwatch rank and the season track. Added inside v4 with a default, so older v4 files load unchanged. */
  owRank: OwRankSchema.default({ ...DEFAULT_OW_RANK }),
  /** Phone view on your home Wi-Fi (text only, paired by QR code). Off by default. Added inside v4 with a default. */
  phoneView: PhoneViewSchema.default({ enabled: false, port: 47821 }),
  /** Phone camera over your home Wi-Fi (WebRTC, paired by the same QR code, HTTPS on its own port). Off until asked for. Added inside v4 with a default. */
  phoneCamera: PhoneViewSchema.default({ enabled: false, port: 47822 }),
  /** Count reps and call out fixes with this PC's own voice during a set. On by default. Added inside v4 with a default. */
  voice: z.boolean().default(true),
  /** Sound effects. On by default (cv, 2026-12-24). Replaces `sound`, which was off by default. Added inside v4 with a default. */
  sfx: SfxSchema.default({ ...DEFAULT_SFX }),
  /** Weekly and monthly highlight videos. Off until asked for. Added inside v4 with a default. */
  highlights: HighlightsSchema.default({ ...DEFAULT_HIGHLIGHTS })
})
export type Settings = z.infer<typeof SettingsSchema>

export const DEFAULT_SETTINGS: Settings = {
  version: 4, camera: null, mirror: true, onboarded: false, routine: { ...DEFAULT_ROUTINE }, games: [], motion: 'system', lastSetupOkAt: null,
  dailyQuota: DEFAULT_DAILY_QUOTA,
  streamWidget: { enabled: false, port: 47820 },
  discordPresence: false,
  flexCheck: { enabled: false, salt: 0 },
  quotaNudge: { enabled: false, hour: 19 },
  challenges: { ...DEFAULT_CHALLENGE_RULES, allowed: [...DEFAULT_CHALLENGE_RULES.allowed] },
  fpsLock: { overwatch: false, fps: 20 },
  autoStart: true,
  gamesScanned: false,
  coach: { ...DEFAULT_COACH },
  autoUpdate: true,
  owRank: { ...DEFAULT_OW_RANK },
  phoneView: { enabled: false, port: 47821 },
  phoneCamera: { enabled: false, port: 47822 },
  voice: true,
  sfx: { ...DEFAULT_SFX },
  highlights: { ...DEFAULT_HIGHLIGHTS }
}

/** Upgrades older settings files without losing choices. */
export function migrateSettings(raw: unknown): Settings | null {
  const v4 = SettingsSchema.safeParse(raw)
  if (v4.success) {
    // Someone who had switched off the coach's alarm and finish sounds asked for quiet: the new effects start off too.
    const quiet = !v4.data.coach.sounds && typeof raw === 'object' && raw !== null && !('sfx' in raw)
    return quiet ? { ...v4.data, sfx: { ...DEFAULT_SFX, on: false } } : v4.data
  }
  const v3 = SettingsV3Schema.safeParse(raw)
  if (v3.success) return SettingsSchema.parse({ ...v3.data, version: 4, flexCheck: { ...DEFAULT_SETTINGS.flexCheck }, quotaNudge: { ...DEFAULT_SETTINGS.quotaNudge }, challenges: { ...DEFAULT_SETTINGS.challenges, allowed: [...DEFAULT_SETTINGS.challenges.allowed] }, fpsLock: { ...DEFAULT_SETTINGS.fpsLock }, autoStart: true, gamesScanned: false, coach: { ...DEFAULT_COACH }, autoUpdate: true, owRank: { ...DEFAULT_OW_RANK }, phoneView: { ...DEFAULT_SETTINGS.phoneView }, phoneCamera: { ...DEFAULT_SETTINGS.phoneCamera }, voice: true, sfx: { ...DEFAULT_SFX } })
  const v2 = SettingsV2Schema.safeParse(raw)
  if (v2.success) return SettingsSchema.parse({ ...v2.data, version: 4, dailyQuota: DEFAULT_DAILY_QUOTA, streamWidget: { ...DEFAULT_SETTINGS.streamWidget }, discordPresence: false, flexCheck: { ...DEFAULT_SETTINGS.flexCheck }, quotaNudge: { ...DEFAULT_SETTINGS.quotaNudge }, challenges: { ...DEFAULT_SETTINGS.challenges, allowed: [...DEFAULT_SETTINGS.challenges.allowed] }, fpsLock: { ...DEFAULT_SETTINGS.fpsLock }, autoStart: true, gamesScanned: false, coach: { ...DEFAULT_COACH }, autoUpdate: true, owRank: { ...DEFAULT_OW_RANK }, phoneView: { ...DEFAULT_SETTINGS.phoneView }, phoneCamera: { ...DEFAULT_SETTINGS.phoneCamera }, voice: true, sfx: { ...DEFAULT_SFX } })
  const v1 = SettingsV1Schema.safeParse(raw)
  if (v1.success) return { ...DEFAULT_SETTINGS, camera: v1.data.camera, mirror: v1.data.mirror }
  return null
}

// Fields with a .default() must not fill in their default when a patch leaves them out (that would silently switch
// them off on every unrelated change), so the patch uses the plain schemas.
export const SettingsPatchSchema = SettingsSchema.omit({ version: true })
  .extend({ challenges: ChallengeRulesSchema, fpsLock: FpsLockSchema, autoStart: z.boolean(), gamesScanned: z.boolean(), coach: CoachSchema, autoUpdate: z.boolean(), owRank: OwRankSchema, phoneView: PhoneViewSchema, phoneCamera: PhoneViewSchema, voice: z.boolean(), sfx: SfxSchema, highlights: HighlightsSchema })
  .partial()
  .strict()
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>

/** One diagnostics log event. Small and structured; never image data. */
export const LogEventSchema = z.object({
  type: z.string().min(1).max(64),
  data: z.record(z.string(), z.unknown()).default({})
})
export type LogEvent = z.infer<typeof LogEventSchema>

export interface SystemInfo {
  platform: string
  /** e.g. "Windows 11 Home" */
  osName: string
  /** e.g. "24H2" */
  osVersion: string | null
  /** e.g. "26100.2314" */
  osBuild: string | null
  kernel: string
  /** Architecture the app was built for (x64 / arm64). */
  appArch: string
  /** Architecture of the operating system itself. */
  osArch: string
  /** True when an x64 build runs under ARM64 emulation. */
  emulated: boolean
  electron: string
  chrome: string
  node: string
  appVersion: string
  /** Windows' camera consent for desktop apps: granted / denied / restricted / unknown / not-applicable. */
  cameraAccess: string
  gpu: string | null
  /** Where detection came from, so the report never looks more certain than it is. */
  source: string
}

export interface RuntimeConfig {
  e2e: boolean
  /** How this copy was installed: 'store' (Microsoft Store), 'installer' (GitHub) or 'source' (dev and tests). */
  distribution: 'store' | 'installer' | 'source'
  /** Test-only: today's flex check comes up at this point of the ready check. Never set in normal use. */
  flexSlot?: FlexSlot
}


export type LaunchResult = { ok: true; capped?: number } | { ok: false; error: string }

/** Overwatch FPS lock as the renderer sees it. */
export type FpsLockView =
  | { state: 'off' }
  | { state: 'no_file' }
  | { state: 'locked'; fps: number; running: boolean }
  | { state: 'unlocked'; running: boolean }
  | { state: 'error'; message: string }
export interface FpsLockEventView { status: FpsLockView; closed: boolean }

/** Installed games found and added (names), and the settings after adding them. */
export interface DetectGamesResult { added: string[]; found: number; settings: Settings }

/** The set coach as the renderer sees it. */
export interface CoachView {
  enabled: boolean
  mode: 'off' | 'work' | 'game'
  game: string | null
  phase: MatchPhase | null
  /** How LevelUp learns a match ended: the game's own local client, the end screen, or your hotkey (and the game closing). */
  matchData: 'client' | 'screen' | 'hotkey' | null
  gamesSinceSet: number
  /** What each of those games' end screens said (win, loss, or null when unknown), oldest first. */
  results: Array<MatchResult | null>
  everyGames: number
  ringOn: 'games' | 'loss' | 'time'
  playMinutes: number
  /** Minutes of play left on the play timer (0 = the set comes at the next match end), or null when it isn't running. */
  playLeft: number | null
  /** How long the work loop running now lasts (the first after start-up is longer). */
  loopMinutes: number
  nextWorkAt: number | null
  ringing: boolean
  reason: DueReason | null
  /** The game whose end-of-match sound to listen for right now, else null. */
  listen: GameKey | null
  /** When the set waiting now became due (epoch ms), snoozed or not, else null. */
  owedSince: number | null
  /** When the alarm starts, while the match-end countdown runs (epoch ms), else null. */
  ringsAt: number | null
  snoozesLeft: number
  snoozedUntil: number | null
  /** The screen check has seen only black while the game is open: it can't see the game (exclusive full screen). */
  screenBlind: boolean
}

/** The season track's data as the renderer sees it. `changes` are what the last update added (for the rank-up moment). */
export interface RankView {
  file: RankFile
  changes: RankChange[]
  /** A profile check is in flight. */
  checking: boolean
}
export const ManualRankSchema = z.object({ role: z.enum(OW_ROLES), tier: z.enum(OW_TIERS), division: z.number().int().min(1).max(5) }).strict()

export interface PickedShortcut {
  path: string
  suggestedName: string
}

export interface StartupMetrics {
  /** Process start → window ready to show, ms. */
  windowReadyMs: number | null
}

/** What the renderer contributes to an exported log. */
export const ExportPayloadSchema = z.object({
  includePose: z.boolean(),
  thresholds: z.record(z.string(), z.number()),
  metrics: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
  repEvents: z.array(z.record(z.string(), z.unknown())).max(5000),
  corrections: z.array(z.record(z.string(), z.unknown())).max(5000),
  /** Only present when includePose is true: recent landmark frames, numbers only. */
  pose: z.array(z.object({ t: z.number(), landmarks: z.array(z.array(z.number()).length(4)).length(33).nullable() })).max(900).optional()
})
export type ExportPayload = z.infer<typeof ExportPayloadSchema>

export type TwitchStatusView =
  | { state: 'not_configured' }
  | { state: 'signed_out' }
  | { state: 'waiting'; userCode: string; verificationUri: string; expiresAt: number }
  | { state: 'signed_in'; login: string }
  | { state: 'error'; message: string }

export type ChallengeLinkStatus = 'off' | 'connecting' | 'live' | 'retrying'
/** Viewer challenges as the renderer sees them: the queue and the last verdict. Text and numbers only. */
export interface ChallengeView { status: ChallengeLinkStatus; state: ChallengeState; verdict: ChallengeVerdict | null }

export interface FlexEntryView { id: string; takenAt: number; late: boolean; shot: FlexShotId | null }
export interface FlexListResult { available: boolean; entries: FlexEntryView[] }
export type FlexSaveResult = { ok: true; entry: FlexEntryView } | { ok: false; reason: 'off' | 'unavailable' | 'done_today' | 'invalid' | 'error' }
/** What the user types to delete every flex check photo. */
export const FLEX_DELETE_ALL_PHRASE = 'delete my photos'

export type ExportResult = { ok: true; path: string; bytes: number } | { ok: false; reason: 'cancelled' | 'error'; message?: string }

/** What the stream widget shows. Text and numbers only. */
export const WidgetStateSchema = z.object({
  phase: z.enum(['idle', 'move', 'ready']),
  count: z.number().int(),
  target: z.number().int().min(0),
  unit: z.string().max(40),
  exercise: z.string().max(40),
  level: z.number().int().min(1),
  xpIntoLevel: z.number().min(0),
  xpForNextLevel: z.number().min(1),
  streak: z.number().int().min(0),
  quotaReps: z.number().int().min(0),
  quota: z.number().int().min(1),
  fighter: z.object({ legs: z.number().min(0).max(1), arms: z.number().min(0).max(1), chest: z.number().min(0).max(1), core: z.number().min(0).max(1) }),
  /** The next viewer challenge, if challenges are on. Twitch login names only (text). */
  challenge: z.object({ id: z.string().max(80), viewer: z.string().max(40), reps: z.number().int().min(1), exercise: z.string().max(40), waiting: z.number().int().min(0) }).nullable().default(null),
  /** Gym rank once placed: "Gold 2", its 0-44 ladder step (for the rank-up alert) and SR. Text and numbers only. */
  gymRank: z.object({ name: z.string().max(24), step: z.number().int().min(0).max(44), sr: z.number().int().min(0) }).nullable().default(null),
  /** The set you owe right now, for chat to see: how many, since when, and how often you've snoozed it. */
  owed: z.object({ reps: z.number().int().min(1), unit: z.string().max(40), since: z.number(), snoozes: z.number().int().min(0), lost: z.boolean() }).nullable().default(null),
  /** How the last set today ended. `id` changes with each set, so the widget announces it once. */
  lastSet: z.object({ id: z.string().max(64), reps: z.number().int().min(0), skipped: z.boolean(), flawless: z.boolean(), sr: z.number().int() }).nullable().default(null),
  /** Clean reps in a row, across sets. */
  clean: z.number().int().min(0).default(0)
}).strict()
export type WidgetState = z.infer<typeof WidgetStateSchema>

/** Phone view, as Settings shows it. `qr` is the pairing link as QR modules (dark = true); `url` holds the pairing secret. */
export interface PhoneStatus { running: boolean; url: string | null; qr: boolean[][] | null; error: string | null }
/** A phone camera asking to connect: its WebRTC offer, for the app window to answer through phoneCameraAnswer. */
export interface PhoneCameraOffer { id: number; sdp: string }
export const PhoneCameraAnswerSchema = z.object({ id: z.number().int().nonnegative(), sdp: z.string().min(10).max(20_000).nullable() })

/** Auto-update, as Settings and Home show it. */
export type UpdateStatus =
  | { kind: 'unsupported' }
  /** The Microsoft Store package: the Store keeps it up to date. */
  | { kind: 'store' }
  | { kind: 'off' }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'error'; message: string }
export interface UpdateView {
  /** The version running now. */
  current: string
  status: UpdateStatus
  /** When GitHub last answered (epoch ms), or null. */
  checkedAt: number | null
}
