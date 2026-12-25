import type { CueId, SoundPack, SoundPackResult } from '../shared/sounds'
import type { ActiveSession, GameKey, HighlightClip, OwRole, OwTier, SessionRecord, SoundPrint } from '@readyup/session'
import type {
  ChallengeView, CoachView, DetectGamesResult, ExportPayload, FpsLockEventView, FpsLockView, ExportResult, HighlightsView, NewHighlightVideo, FlexListResult, FlexSaveResult, Game, TwitchStatusView, LaunchResult, PhoneCameraOffer, PhoneStatus, PickedShortcut, RankView, RuntimeConfig, Settings, SettingsPatch, StartupMetrics, SystemInfo, UpdateView, WidgetState
} from '../shared/ipc'

export interface ReadyUpApi {
  getSystemInfo(): Promise<SystemInfo>
  getStartupMetrics(): Promise<StartupMetrics>
  getRuntimeConfig(): Promise<RuntimeConfig>
  getSettings(): Promise<Settings>
  updateSettings(patch: SettingsPatch): Promise<Settings>
  log(type: string, data?: Record<string, unknown>): void
  exportLog(payload: ExportPayload): Promise<ExportResult>
  /** Opens the operating system's camera privacy settings. Returns false where unsupported. */
  openCameraSettings(): Promise<boolean>
  /** Windows Settings → Apps → Startup (the Store package's sign-in switch lives there). */
  openStartupSettings(): Promise<boolean>
  notify(title: string, body: string): Promise<boolean>

  listHistory(): Promise<SessionRecord[]>
  saveRecord(record: SessionRecord): Promise<SessionRecord[]>
  addMatch(sessionId: string, match: { at: number; result: 'win' | 'loss' | 'draw' | null; note?: string }): Promise<SessionRecord[]>
  exportHistory(): Promise<ExportResult>
  /** Deletes history, the active session and settings. Requires the literal string "DELETE". */
  deleteAllData(confirm: 'DELETE'): Promise<Settings>

  loadActiveSession(): Promise<ActiveSession | null>
  saveActiveSession(session: ActiveSession): Promise<void>
  clearActiveSession(): Promise<void>

  pickShortcut(): Promise<PickedShortcut | null>
  validateGame(game: Game): Promise<LaunchResult>
  launchGame(gameId: string, sessionId: string | null): Promise<LaunchResult>
  /** Looks for installed games (Steam, shortcuts, installed apps; local and read-only) and adds new ones. */
  detectGames(): Promise<DetectGamesResult>

  /** Sends the latest state to the stream widget (ignored while it's off). */
  pushWidgetState(state: WidgetState): void
  widgetStatus(): Promise<{ running: boolean; url: string | null; error: string | null }>
  /** Phone view: whether it's listening on the home network, and the pairing link + QR code. */
  phoneStatus(): Promise<PhoneStatus>
  /** Makes a new pairing code; phones paired with the old one stop updating. */
  phoneNewCode(): Promise<PhoneStatus>
  /** Phone camera: whether its HTTPS page is listening, and the link + QR code (same pairing code as the phone view). */
  phoneCameraStatus(): Promise<PhoneStatus>
  /** A phone opened the camera page and wants to stream: answer its WebRTC offer with phoneCameraAnswer. */
  onPhoneCameraOffer(cb: (offer: PhoneCameraOffer) => void): () => void
  /** The answer to a phone's offer, or null to turn it away. */
  phoneCameraAnswer(id: number, sdp: string | null): Promise<boolean>
  /** Copies short text (a link) to the clipboard. */
  copyText(text: string): Promise<boolean>
  discordStatus(): Promise<'off' | 'not_configured' | 'connecting' | 'connected' | 'no_discord'>
  /** Saves a share card PNG (data URL) where the user picks. */
  saveShareCard(pngDataUrl: string, kind: string): Promise<ExportResult>
  /** Puts a share card PNG on the clipboard, ready to paste into Discord. */
  copyShareCard(pngDataUrl: string): Promise<boolean>
  /** Saves a weekly recap clip (MP4 or WebM bytes) where the user picks. */
  saveRecapClip(bytes: Uint8Array, week: number): Promise<ExportResult>
  /** Shows the last saved recap clip in its folder (only that file). */
  revealRecapClip(): Promise<boolean>

  /** Highlight videos (opt-in). Set clips are stored encrypted on this PC; finished videos go to Videos\\LevelUp. */
  highlightsState(): Promise<HighlightsView>
  /** Keeps the filmed end of a set. Refused while the switch is off. */
  highlightsAdd(bytes: Uint8Array, clip: HighlightClip): Promise<boolean>
  /** Decrypts one clip, to cut it into a video. */
  highlightsRead(id: string): Promise<Uint8Array | null>
  /** Saves a finished video and clears the clips no later video needs. */
  highlightsFinish(bytes: Uint8Array, video: NewHighlightVideo): Promise<HighlightsView | null>
  highlightsVideo(id: string): Promise<Uint8Array | null>
  /** Shows a finished video in its folder (only ones LevelUp made). */
  highlightsReveal(id: string): Promise<boolean>
  highlightsDeleteClips(): Promise<HighlightsView>

  /** Flex check photos (opt-in). Stored encrypted on this PC; never uploaded. */
  flexList(): Promise<FlexListResult>
  /** Decrypts one photo for display (JPEG data URL), or null. */
  flexRead(id: string): Promise<string | null>
  /** Saves today's flex check. `late`: taken outside its two minutes in a ready check. */
  flexSave(jpegDataUrl: string, late: boolean): Promise<FlexSaveResult>
  flexDelete(id: string): Promise<boolean>
  /** Deletes every photo and the key. `confirm` must be the phrase the user typed (FLEX_DELETE_ALL_PHRASE). */
  flexDeleteAll(confirm: string): Promise<boolean>

  /** Twitch (opt-in by signing in). Device code flow; the token never reaches the renderer. */
  twitchStatus(): Promise<TwitchStatusView>
  twitchSignIn(): Promise<TwitchStatusView>
  twitchCancel(): Promise<TwitchStatusView>
  twitchSignOut(): Promise<TwitchStatusView>
  /** Opens twitch.tv/activate in the default browser (that fixed address only). */
  twitchOpenActivate(): Promise<boolean>
  /** Viewer challenges (needs Twitch sign-in and the switch in Settings). */
  challengeState(): Promise<ChallengeView>
  challengeSkip(): Promise<ChallengeView>
  /** The streamer finished the queue head's set (only the main process decides it was the head). */
  challengeComplete(id: string): Promise<ChallengeView>
  /** New stream: empties the queue and resets the per-stream cap. */
  challengeReset(): Promise<ChallengeView>
  onChallenge(cb: (v: ChallengeView) => void): () => void
  /** Overwatch FPS lock (switched in Settings → Games). */
  fpsLockStatus(): Promise<FpsLockView>
  onFpsLock(cb: (e: FpsLockEventView) => void): () => void
  /** Set coach: alarms after games and on the work loop. */
  coachState(): Promise<CoachView>
  onCoach(cb: (v: CoachView) => void): () => void
  coachSnooze(): Promise<CoachView>
  /** The match end was a false alarm: take it back and keep playing. */
  coachNotOver(): Promise<CoachView>
  /** Quit was asked for: show the guard, with the open game's name if there is one. */
  onQuitGuard(cb: (game: string | null) => void): () => void
  /** The guard's "Keep LevelUp running": goes back to the tray if it came from there. */
  quitKeep(): Promise<void>
  /** The guard's hold finished: quit LevelUp. */
  quitConfirm(): Promise<void>
  /** The screen saw a match end: keep the sound around it as a print for this game. */
  onCoachLearn(cb: (game: GameKey) => void): () => void
  /** A learned end-of-match sound was heard. */
  coachSoundEnd(game: GameKey): Promise<CoachView>
  /** The game's sound just cut out the way it does at a match end: the screen check looks closely. Sends nothing else. */
  coachSoundCue(game: GameKey): void
  soundPrints(game: GameKey): Promise<SoundPrint[]>
  /** 2 s of band loudness (20 × 24 numbers), never audio. */
  soundPrintLearn(game: GameKey, sting: number[][]): Promise<SoundPrint[]>
  /** Your own sounds, kept on this PC. Load and pick ask for the file themselves. */
  soundPack(): Promise<SoundPack>
  soundPackLoad(): Promise<SoundPackResult>
  soundPick(cue: CueId): Promise<SoundPackResult>
  /** Back to LevelUp's own sound, for one moment or (null) all of them. `lastOnly` takes back just the newest. */
  soundClear(cue: CueId | null, lastOnly?: boolean): Promise<SoundPack>
  /** A set was finished (camera-counted or self-reported, not skipped). */
  coachSetDone(skipped: boolean): Promise<CoachView>
  /** The finish moment is over: LevelUp minimizes, so the game (or your work) comes back. */
  coachBack(): Promise<void>
  /** A ready check is under way, so the coach must not ring over it. */
  coachBusy(busy: boolean): void
  /** Auto-update (only after the user says yes; talks only to GitHub Releases). */
  updateState(): Promise<UpdateView>
  onUpdate(cb: (v: UpdateView) => void): () => void
  updateCheck(): Promise<UpdateView>
  /** Installs a downloaded update now: LevelUp closes and opens again in a few seconds. */
  updateRestart(): Promise<boolean>

  /** Overwatch rank and the season track. */
  rankState(): Promise<RankView>
  /** Your rank, typed in. Stored as "you entered", separate from profile readings. */
  rankSetManual(reading: { role: OwRole; tier: OwTier; division: number }): Promise<RankView>
  /** Reads your public Blizzard profile now (only when switched on in Settings). */
  rankCheck(): Promise<RankView>
  /** Closes this season (kept in past seasons) and starts a fresh track. */
  rankNewSeason(): Promise<RankView>
  onRank(cb: (v: RankView) => void): () => void
}
