import { create } from 'zustand'
import type { ActiveSession, FlexSlot, SessionRecord } from '@readyup/session'
import { DEFAULT_SETTINGS, type ChallengeView, type CoachView, type HighlightsView, type RankView, type RuntimeConfig, type Settings, type UpdateView } from '@shared/ipc'

export type Screen =
  | 'boot' | 'onboarding' | 'lobby' | 'setup' | 'move' | 'ready' | 'history' | 'settings' | 'diagnostics' | 'flex' | 'alarm' | 'season' | 'setdone'

export type SettingsTab = 'routine' | 'games' | 'alarms' | 'camera' | 'streaming' | 'app'

/** A finished set between games: what the finish moment shows, and where it hands you back to. */
export interface FinishedSet {
  id: string
  /** The game or "work" that was interrupted, or null when you started the set yourself. */
  backTo: string | null
  /** The viewer whose challenge this set answered. */
  viewer: string | null
}

export interface AppStore {
  screen: Screen
  /** Where camera setup returns to when it's finished. */
  returnTo: Screen | null
  settings: Settings
  /** The Settings tab that's open. Kept while LevelUp runs, so coming back lands where you were. */
  settingsTab: SettingsTab
  runtime: RuntimeConfig
  active: ActiveSession | null
  /** The active session was restored after a restart; the Lobby offers Resume or Discard. */
  recovered: boolean
  history: SessionRecord[]
  toast: { text: string; tone: 'info' | 'error' } | null
  reducedMotion: boolean
  /** Flex check: whether this PC can encrypt photos, and when photos were taken. Loaded only when the feature is on. */
  flex: { available: boolean; taken: number[] } | null
  /** Today's flex check stopped the ready check here; after the photo (or Not now) it carries on to `next`. */
  flexPrompt: { slot: FlexSlot; openedAt: number; next: Screen; returnTo: Screen | null } | null
  /** Twitch viewer challenges (queue and connection), kept fresh by the main process. */
  challenges: ChallengeView | null
  /** Set coach: game or work mode, and whether the alarm is ringing. */
  coach: CoachView | null
  /** Auto-update status from the main process (null until it answers). */
  update: UpdateView | null
  /** Overwatch rank readings and the season, kept fresh by the main process. */
  rank: RankView | null
  /** The rank-up or new-gear moment to play once (full motion), or null. */
  rankMoment: { tag: string; title: string; gear: string | null; key: number } | null
  /** The set that just finished, while its moment is on screen. */
  finished: FinishedSet | null
  /** Highlight videos: clips waiting and videos made, or null before main answers. */
  highlights: HighlightsView | null
  /** Whether this set is being filmed for the highlight video right now, or will be for its last reps. */
  filming: 'off' | 'soon' | 'on'
  makingVideo: { key: string; progress: number } | null
  /** The highlight video just made, until it's watched or put away. */
  freshVideo: string | null
  /** Quit was asked for: the guard asks first, and names the game if one is open. */
  quitGuard: { game: string | null } | null
}

export const useStore = create<AppStore>(() => ({
  screen: 'boot',
  returnTo: null,
  settings: DEFAULT_SETTINGS,
  settingsTab: 'routine',
  runtime: { e2e: false, distribution: 'source' },
  active: null,
  recovered: false,
  history: [],
  toast: null,
  reducedMotion: false,
  flex: null,
  flexPrompt: null,
  challenges: null,
  coach: null,
  update: null,
  rank: null,
  rankMoment: null,
  finished: null,
  highlights: null,
  filming: 'off',
  makingVideo: null,
  freshVideo: null,
  quitGuard: null
}))
