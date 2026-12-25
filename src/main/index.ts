import { BrowserWindow, Menu, Notification, Tray, desktopCapturer, globalShortcut, nativeImage, app, clipboard, dialog, ipcMain, ClipboardItem, safeStorage, screen, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { uptime } from 'node:os'
import { join } from 'node:path'
import { IPC } from '../shared/channels'
import { z } from 'zod'
import { KNOWN_GAMES, MatchSchema, parseBattleTag, SessionRecordSchema, flexPlan, progressState, quotaNudge, type Frame, type GameKey } from '@readyup/session'
import {
  ExportPayloadSchema, GameSchema, type CoachView, type DetectGamesResult, LogEventSchema, SettingsPatchSchema, WidgetStateSchema, FLEX_DELETE_ALL_PHRASE,
  ManualRankSchema, PhoneCameraAnswerSchema, NewHighlightVideoSchema, type HighlightsView, type RankView, type ChallengeView, type ExportResult, type FlexEntryView, type FlexSaveResult, type LaunchResult, type RuntimeConfig, type StartupMetrics, type SystemInfo
} from '../shared/ipc'
import { launchGame, pickShortcut, testLaunches, validateGame } from './launcher'
import { EventLog, buildExport } from './log'
import { handleAppProtocol, registerAppScheme } from './protocol'
import { APP_ORIGIN, DEV_CSP, isLocalUrl, isTrustedOrigin } from './security'
import { ActiveSessionStore, HistoryStore, SettingsStore, writeFileAtomic } from './storage'
import { legacyDir, resolveUserData, type MigrationResult } from './migrate'
import { wipeLeftovers } from './wipe'
import { WidgetServer } from './widget'
import { PhoneServer } from './phone'
import { PhoneCameraServer } from './phone-camera'
import { DISCORD_CLIENT_ID, DiscordPresence, activityFor } from './discord'
import { getSystemInfo } from './system'
import { cardFileName, decodeCardPng } from './share'
import { clipFileName, decodeRecapClip } from './recap'
import { HighlightStore } from './highlights'
import { FlexStore, decodeFlexJpeg, type FlexEntry, type KeyProtector } from './flex'
import { TWITCH_ACTIVATE_URL, TWITCH_CLIENT_ID, TWITCH_HOST, TwitchAuth } from './twitch'
import { TwitchEvents } from './twitch-events'
import { OverwatchLock, isOverwatch, listWindowsProcesses } from './game-lock'
import { detectGames, mergeDetected } from './game-detect'
import { CoachRunner, MATCH_OVER_HOTKEY } from './coach'
import { SoundPrintStore } from './sound-prints'
import { SoundPackStore } from './sound-pack'
import { CueSchema, type SoundPackResult } from '../shared/sounds'
import { OW_PROFILE_HOST, RankService, RankStore, fetchProfileRanks } from './rank'
import { valorantMatchPhase } from './riot-local'
import { UpdateRunner, type UpdateEngine } from './updater'
import { detectDistribution, leaveAtStartupLaunch, STARTUP_SETTINGS_URI } from './distribution'
import { createElectronEngine, createFakeEngine } from './update-engine'
import { MIN_SIZE, placeWindow, readWindowState, type WindowState } from './window-state'

const processStart = Date.now() - process.uptime() * 1000
const E2E = process.env.READYUP_E2E === '1'
const devServer = !app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : null

// Test isolation: end-to-end tests get their own profile folder.
if (E2E && process.env.READYUP_USER_DATA) app.setPath('userData', process.env.READYUP_USER_DATA)
// Renamed from "Ready Up": the first LevelUp run copies %APPDATA%\Ready Up into %APPDATA%\LevelUp
// (copy, verify, mark; the old folder is never touched). Tests point the appData root at a temp folder.
let migration: MigrationResult | null = null
if (!(E2E && process.env.READYUP_USER_DATA)) {
  migration = resolveUserData(E2E && process.env.READYUP_APP_DATA ? process.env.READYUP_APP_DATA : app.getPath('appData'))
  app.setPath('userData', migration.dir)
}

if (E2E) {
  // Chromium's synthetic camera, so tests run without hardware. Never enabled in normal use.
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  // The fake-UI flag auto-approves camera prompts and bypasses our permission handler,
  // so the permission-denied test runs without it.
  if (process.env.READYUP_E2E_DENY_CAMERA !== '1') app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
  if (process.env.READYUP_FAKE_VIDEO) app.commandLine.appendSwitch('use-file-for-fake-video-capture', process.env.READYUP_FAKE_VIDEO)
  if (process.env.READYUP_DISABLE_GPU === '1') app.disableHardwareAcceleration()
  // Chromium's own network log covers every process, so tests can prove nothing left the machine.
  if (process.env.READYUP_NETLOG) app.commandLine.appendSwitch('log-net-log', process.env.READYUP_NETLOG)
}
const denyCameraForTest = E2E && process.env.READYUP_E2E_DENY_CAMERA === '1'

// MediaPipe needs WebGL to read camera frames, even when inference runs on the CPU. On machines
// whose GPU is blocklisted or broken, Chromium no longer falls back to its software renderer
// (SwiftShader) unless this flag is set. The flag is named "unsafe" because it widens attack
// surface for untrusted web content; LevelUp loads only its own bundled code under a strict CSP
// with no remote content, so the trade-off favours a working tracker.
app.commandLine.appendSwitch('enable-unsafe-swiftshader')

// The phone camera connects phone to PC directly on the home network. Chromium normally hides this PC's
// network address from web pages behind a random .local name; LevelUp loads no web pages, and phones
// don't always resolve those names, so it offers the plain home-network address instead.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')

registerAppScheme()

// Windows needs an app id for notifications (it matches electron-builder's appId).
if (process.platform === 'win32') app.setAppUserModelId('app.readyup.desktop')

const e2eDistribution = E2E && process.env.READYUP_E2E_DISTRIBUTION === 'store' ? 'store' : undefined
const distribution = detectDistribution({ platform: process.platform, packaged: app.isPackaged, windowsStore: process.windowsStore, e2e: e2eDistribution })
const runtime: RuntimeConfig = {
  distribution,
  e2e: E2E,
  flexSlot: E2E && (process.env.READYUP_E2E_FLEX_SLOT === 'before' || process.env.READYUP_E2E_FLEX_SLOT === 'after') ? process.env.READYUP_E2E_FLEX_SLOT : undefined
}

const log = new EventLog()
const blockedRequests: Array<{ url: string; at: string }> = []
let store: SettingsStore
let history: HistoryStore
let active: ActiveSessionStore
let flex: FlexStore
let highlights: HighlightStore
let twitch: TwitchAuth
/** Tests can swap in a fake app id, or blank it with READYUP_E2E_TWITCH_CLIENT_ID="" to see the unconfigured state. */
const twitchClientId = (): string => (E2E && process.env.READYUP_E2E_TWITCH_CLIENT_ID !== undefined ? process.env.READYUP_E2E_TWITCH_CLIENT_ID : TWITCH_CLIENT_ID)
let challenges: TwitchEvents
let owLock: OverwatchLock
let coach: CoachRunner
let updater: UpdateRunner
let prints: SoundPrintStore
let soundPack: SoundPackStore
let rankStore: RankStore
let rank: RankService
let rankChecking = false
let rankTimer: NodeJS.Timeout | null = null
const rankView = (changes: RankView['changes'] = []): RankView => ({ file: rank.state(), changes, checking: rankChecking })
async function checkRank(reason: 'start' | 'match' | 'manual'): Promise<RankView> {
  rankChecking = true
  mainWindow?.webContents.send(IPC.rankEvent, rankView())
  try { await rank.check(reason) } finally { rankChecking = false }
  const v = rankView()
  mainWindow?.webContents.send(IPC.rankEvent, v)
  return v
}
/** Overwatch's profile updates a few minutes after a match, so look then (and again when the game closes). */
function rankAfterMatch(): void {
  if (!store.get().owRank.profile) return
  if (rankTimer) clearTimeout(rankTimer)
  rankTimer = setTimeout(() => { rankTimer = null; void checkRank('match') }, E2E ? 200 : 4 * 60_000)
  rankTimer.unref?.()
}
let lastCoachGame: string | null = null
const GameKeyArg = z.enum(KNOWN_GAMES.map((g) => g.key) as [GameKey, ...GameKey[]])
/** Tests drive the process list and VALORANT's phase through files. */
const e2eLines = (file: string | undefined): string[] => (file && existsSync(file) ? readFileSync(file, 'utf8').split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean) : [])

let hotkeyOn = false
let alarmOnTop = false
/** Told once per game session that the screen check sees only black. */
let blindTold = false
/** Reacts to the coach: the match-over hotkey only while a game runs; on ringing, LevelUp comes to the front. */
function onCoachView(v: CoachView, startedRinging: boolean, startedCountdown: boolean): void {
  mainWindow?.webContents.send(IPC.coachEvent, v)
  const ow = 'Overwatch 2'
  if ((startedCountdown || startedRinging) && v.game === ow) rankAfterMatch()
  if (lastCoachGame === ow && v.game !== ow) rankAfterMatch()
  lastCoachGame = v.game
  const wantHotkey = v.mode === 'game' && !E2E
  if (wantHotkey && !hotkeyOn) hotkeyOn = globalShortcut.register(MATCH_OVER_HOTKEY, () => { log.add({ type: 'coach.match_over_hotkey', data: {} }); coach.input({ type: 'match_over' }) })
  if (!wantHotkey && hotkeyOn) { globalShortcut.unregister(MATCH_OVER_HOTKEY); hotkeyOn = false }
  if (v.screenBlind && !blindTold) {
    blindTold = true
    if (Notification.isSupported() && !E2E) {
      const n = new Notification({ title: `LevelUp can't see ${v.game ?? 'your game'}`, body: 'Set its Display Mode to Borderless Windowed so match ends count, or press Ctrl+Alt+M when a match ends.', silent: true })
      n.on('click', focusMain)
      n.show()
    }
  }
  if (!v.game) blindTold = false
  if (startedCountdown && v.ringsAt !== null) {
    const secs = Math.round((v.ringsAt - Date.now()) / 1000)
    log.add({ type: 'coach.countdown', data: { seconds: secs } })
    if (Notification.isSupported() && !E2E) {
      const n = new Notification({ title: 'GG', body: `Queue up now, then do your set while you wait. LevelUp opens in ${secs} s. Still playing? Tap "Still in a match" there.`, silent: true })
      n.on('click', focusMain)
      n.show()
    }
  }
  if (startedRinging) {
    log.add({ type: 'coach.ring', data: { reason: v.reason, mode: v.mode } })
    bringToFront()
    mainWindow?.flashFrame(true)
    alarmOnTop = true
    if (Notification.isSupported() && !E2E) {
      const n = new Notification({ title: 'Set time', body: v.reason === 'work' || v.reason === 'play' ? 'Time to move. Your set is waiting.' : 'Game over. Get up and do your set.' })
      n.on('click', focusMain)
      n.show()
    }
  }
  if (!v.ringing && alarmOnTop) {
    alarmOnTop = false
    mainWindow?.setAlwaysOnTop(false)
    mainWindow?.flashFrame(false)
  }
}
function syncFpsLock(): Promise<unknown> {
  const f = store.get().fpsLock
  return owLock.sync(f.overwatch, f.fps)
}
let lastVerdict: ChallengeView['verdict'] = null
const challengeView = (): ChallengeView => ({ status: challenges.getStatus(), state: challenges.getState(), verdict: lastVerdict })
/** Connects EventSub only while signed in to Twitch AND challenges are switched on. */
function syncChallenges(): void {
  challenges?.sync(store.get().challenges, twitch.getStatus().state === 'signed_in')
}

/**
 * The flex check key is protected by the OS (DPAPI on Windows). Linux's plain-text fallback isn't real protection,
 * so it counts as unavailable. Tests use a throwaway protector, only in E2E mode.
 */
const flexProtector: KeyProtector = E2E && process.env.READYUP_E2E_FLEX_TEST_KEY
  ? { available: () => true, protect: (k) => Buffer.from(k.map((x) => x ^ 0xa5)), unprotect: (b) => Buffer.from(b.map((x) => x ^ 0xa5)) }
  : {
      available: () => safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'),
      protect: (k) => safeStorage.encryptString(k.toString('base64')),
      unprotect: (b) => Buffer.from(safeStorage.decryptString(b), 'base64')
    }

/**
 * One cheap timer, once a minute, only while the evening nudge is on (nothing runs otherwise, to keep idle cost at
 * zero): one notification per day after the chosen hour if the daily quota isn't done. The flex check needs no
 * timer: it comes up inside a ready check.
 */
let minuteTimer: NodeJS.Timeout | null = null
function syncMinuteTimer(): void {
  const on = store.get().quotaNudge.enabled
  const tick = (): void => { checkQuotaNudge() }
  if (!on && minuteTimer) { clearInterval(minuteTimer); minuteTimer = null }
  if (on && !minuteTimer) { minuteTimer = setInterval(tick, 60_000); tick() }
}

/** Start at Windows sign-in, minimized to the tray. Only for the installed app (never in dev or tests). */
/** A quiet update leaves this marker so LevelUp comes back in the tray, the way it was. */
const relaunchHiddenFile = join(app.getPath('userData'), 'relaunch-hidden')
const relaunchedHidden = ((): boolean => {
  if (!existsSync(relaunchHiddenFile)) return false
  try { rmSync(relaunchHiddenFile) } catch { /* next start tries again */ }
  return true
})()
const startedHidden = process.argv.includes('--hidden') || relaunchedHidden
function syncAutoStart(): void {
  // The Store package starts with Windows through the startup task in its manifest (switched in Windows Settings).
  if (process.platform !== 'win32' || !app.isPackaged || E2E || distribution === 'store') return
  const want = store.get().autoStart
  app.setLoginItemSettings({ openAtLogin: want, args: ['--hidden'] })
  // Windows lets you switch startup apps off in Task Manager, and LevelUp won't override that. Say so once, when you
  // open LevelUp yourself, so a quiet start at sign-in never silently stops working.
  const now = app.getLoginItemSettings({ args: ['--hidden'] })
  log.add({ type: 'app.autostart', data: { want, registered: now.openAtLogin, willLaunch: now.executableWillLaunchAtLogin } })
  if (want && !now.executableWillLaunchAtLogin && !startedHidden && !autoStartWarned && Notification.isSupported()) {
    autoStartWarned = true
    new Notification({ title: 'LevelUp won\'t start with Windows', body: 'It\'s switched off in Task Manager > Startup apps. Switch LevelUp on there to have it ready after every sign-in.' }).show()
  }
}
let autoStartWarned = false

let tray: Tray | null = null
let quitting = false

/** The window should be maximized the first time it is shown (Electron's maximize() would show it right away). */
let maximizeOnShow = false
/** The alarm or the quit guard brought LevelUp out of the tray, so it goes back there afterwards. */
let raisedFromTray = false
/** The page stopped answering, so it can't show the quit guard. */
let pageStuck = false

/**
 * Quitting always asks first and takes a short hold (cv, 2026-12-24: "when closing / quitting program make it a little
 * harder"), longer while a game is open. Windows shutting down, signing out and updates are never held up: this only
 * guards the tray's Quit and closing the window without a tray. If the page can't ask, LevelUp just quits.
 */
function requestQuit(): void {
  const w = mainWindow
  if (!w || w.isDestroyed() || w.webContents.isCrashed() || pageStuck) {
    quitting = true
    app.quit()
    return
  }
  const game = coach?.view().game ?? null
  log.add({ type: 'app.quit_guarded', data: { game } })
  const fromTray = raisedFromTray || !w.isVisible()
  focusMain()
  raisedFromTray = fromTray
  w.webContents.send(IPC.quitGuard, game)
}
/** A tray icon so LevelUp can keep running quietly while you work or play. Closing the window hides it there. */
function createTray(): void {
  if (E2E || tray) return
  try {
    const file = app.isPackaged ? join(process.resourcesPath, 'tray.png') : join(__dirname, '../../build/icon.png')
    tray = new Tray(nativeImage.createFromPath(file).resize({ width: 16, height: 16 }))
    tray.setToolTip('LevelUp')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open LevelUp', click: focusMain },
      { type: 'separator' },
      { label: 'Quit LevelUp', click: requestQuit }
    ]))
    tray.on('click', focusMain)
  } catch (e) {
    tray = null
    log.add({ type: 'tray.failed', data: { message: (e as Error).message } })
  }
}

function showWindow(w: BrowserWindow): void {
  if (maximizeOnShow) {
    maximizeOnShow = false
    w.maximize()
  }
  w.show()
}

function focusMain(): void {
  if (!mainWindow) return
  raisedFromTray = false
  if (mainWindow.isMinimized()) mainWindow.restore()
  showWindow(mainWindow)
  mainWindow.focus()
}

/** Out of the way: back to the tray if that's where LevelUp came from, otherwise minimized. */
function stepAside(): void {
  if (raisedFromTray && tray) mainWindow?.hide()
  else mainWindow?.minimize()
  raisedFromTray = false
}

/**
 * The alarm's "alt-tab": Windows won't let a background app take the keyboard with focus() alone (it only flashes the
 * taskbar), so LevelUp goes on top of everything, minimizes and restores (which Windows allows), then takes focus.
 * A full-screen game steps aside the same way it does for Alt+Tab.
 */
function bringToFront(): void {
  const w = mainWindow
  if (!w) return
  if (!w.isVisible()) raisedFromTray = true
  w.setAlwaysOnTop(true, 'screen-saver')
  showWindow(w)
  if (!w.isFocused() && process.platform === 'win32') {
    w.minimize()
    w.restore()
  }
  w.moveTop()
  w.focus()
  w.webContents.focus()
}

/** One tiny thumbnail per display for the match-end check. Read in memory and dropped: never saved, never sent. */
async function captureScreens(): Promise<Frame[]> {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 384, height: 216 }, fetchWindowIcons: false })
  return sources.flatMap((s) => {
    const { width, height } = s.thumbnail.getSize()
    return width > 0 && height > 0 ? [{ width, height, data: s.thumbnail.toBitmap(), order: 'bgra' as const }] : []
  })
}
/** Tests show the app a raw 256x144 RGBA frame from a file (empty file: nothing on screen). */
async function e2eScreens(): Promise<Frame[]> {
  const f = process.env.READYUP_E2E_SCREEN
  if (!f || !existsSync(f)) return []
  const data = readFileSync(f)
  return data.length === 256 * 144 * 4 ? [{ width: 256, height: 144, data, order: 'rgba' }] : []
}

function checkQuotaNudge(): void {
  const { enabled, hour } = store.get().quotaNudge
  if (!enabled) return
  const now = new Date()
  const forced = E2E && process.env.READYUP_E2E_NUDGE_NOW === '1'
  if (!forced && now.getHours() < hour) return
  const day = now.toDateString()
  const statePath = join(app.getPath('userData'), 'nudge-state.json')
  try {
    if (existsSync(statePath) && JSON.parse(readFileSync(statePath, 'utf8')).day === day) return
  } catch { /* unreadable state: treat as not nudged */ }
  const nudge = quotaNudge(progressState(history.list(), now.getTime(), store.get().dailyQuota))
  if (!nudge) return
  writeFileAtomic(statePath, JSON.stringify({ day }))
  log.add({ type: 'nudge.sent', data: { title: nudge.title } })
  if (Notification.isSupported()) {
    const n = new Notification({ title: nudge.title, body: nudge.body })
    n.on('click', focusMain)
    n.show()
  }
}
let mainWindow: BrowserWindow | null = null
const widget = new WidgetServer(join(__dirname, '../renderer'), (type, data) => log.add({ type, data }))
const discord = new DiscordPresence(
  E2E && process.env.READYUP_DISCORD_CLIENT_ID !== undefined ? process.env.READYUP_DISCORD_CLIENT_ID : DISCORD_CLIENT_ID,
  E2E && process.env.READYUP_E2E_DISCORD_PIPE ? () => [process.env.READYUP_E2E_DISCORD_PIPE!] : undefined,
  (type, data) => log.add({ type, data })
)

/** Starts or stops the stream widget to match settings. Tests can force a free port with READYUP_E2E_WIDGET_PORT. */
async function syncWidget(): Promise<void> {
  discord.setEnabled(store.get().discordPresence)
  const w = store.get().streamWidget
  if (!w.enabled) return widget.stop()
  const port = E2E && process.env.READYUP_E2E_WIDGET_PORT ? Number(process.env.READYUP_E2E_WIDGET_PORT) : w.port
  await widget.start(port)
}

let phone: PhoneServer | null = null
/** Starts or stops the phone view to match settings. Tests can force a free port with READYUP_E2E_PHONE_PORT. */
async function syncPhone(): Promise<void> {
  if (!phone) return
  const p = store.get().phoneView
  if (!p.enabled) return phone.stop()
  const port = E2E && process.env.READYUP_E2E_PHONE_PORT ? Number(process.env.READYUP_E2E_PHONE_PORT) : p.port
  await phone.start(port)
}
let phoneCamera: PhoneCameraServer | null = null
/** Starts or stops the phone camera page to match settings. Tests can force a free port with READYUP_E2E_PHONE_CAMERA_PORT. */
async function syncPhoneCamera(): Promise<void> {
  if (!phoneCamera) return
  const p = store.get().phoneCamera
  if (!p.enabled) return phoneCamera.stop()
  const port = E2E && process.env.READYUP_E2E_PHONE_CAMERA_PORT ? Number(process.env.READYUP_E2E_PHONE_CAMERA_PORT) : p.port
  await phoneCamera.start(port)
}
/** Offers from phones waiting for the app window's answer. */
const phoneOffers = new Map<number, (sdp: string | null) => void>()
let phoneOfferId = 0
function askWindowToAnswer(sdp: string): Promise<string | null> {
  const wc = mainWindow?.webContents
  if (!wc || wc.isDestroyed()) return Promise.resolve(null)
  const id = ++phoneOfferId
  return new Promise((resolve) => {
    const timer = setTimeout(() => { phoneOffers.delete(id); resolve(null) }, 14_000)
    phoneOffers.set(id, (answer) => { clearTimeout(timer); phoneOffers.delete(id); resolve(answer) })
    wc.send(IPC.phoneCameraOffer, { id, sdp })
  })
}
const startup: StartupMetrics = { windowReadyMs: null }
let systemInfo: Promise<SystemInfo> | null = null

const overwatchFiles = (): { file: string; stateFile: string } => ({
  file: (E2E && process.env.READYUP_E2E_OW_SETTINGS) || join(app.getPath('documents'), 'Overwatch', 'Settings', 'Settings_v0.ini'),
  stateFile: join(app.getPath('userData'), 'overwatch-lock.json')
})

// The uninstaller runs LevelUp once with this switch (build/installer.nsh), so nobody is left with a capped game.
const restoreOnly = process.argv.includes('--restore-games')
if (restoreOnly) {
  try {
    new OverwatchLock({ ...overwatchFiles(), onChange: () => {} }).restoreNow()
  } catch { /* uninstalling carries on either way */ }
  app.exit(0)
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Opening LevelUp again brings it up. A second start at sign-in (--hidden) stays out of sight.
  app.on('second-instance', (_e, argv) => { if (!argv.includes('--hidden')) focusMain() })
}

function hardenSession(): void {
  const ses = session.defaultSession
  // Electron's spellchecker downloads Hunspell dictionaries from Google at startup on Linux, from
  // the browser process (outside the CSP and webRequest). Point it at a local path that doesn't
  // exist and clear the languages, so nothing is fetched.
  ses.setSpellCheckerDictionaryDownloadURL(`${APP_ORIGIN}/no-dictionaries/`)
  ses.setSpellCheckerLanguages([])
  ses.setSpellCheckerEnabled(false)

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details.requestingUrl || wc.getURL()
    const mediaTypes = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    const ok = !denyCameraForTest && permission === 'media' && isTrustedOrigin(origin, devServer) && mediaTypes.every((m) => m === 'video')
    if (!ok) log.add({ type: 'permission.denied', data: { permission } })
    callback(ok)
  })
  // The end-of-match sound: the app's own page may hear the PC's sound output (loopback), only while the set coach is
  // listening for a game's end. The screen track that comes with it is dropped at once by the page.
  ses.setDisplayMediaRequestHandler((req, callback) => {
    const ok = isTrustedOrigin(req.securityOrigin, devServer) && coach?.view().listen != null
    log.add({ type: ok ? 'coach.listen_granted' : 'permission.denied', data: { permission: 'display-capture' } })
    if (!ok) return callback(null)
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((s) => (s[0] ? callback({ video: s[0], audio: 'loopback' }) : callback(null)))
      .catch(() => callback(null))
  })
  ses.setPermissionCheckHandler((_wc, permission, origin) => !denyCameraForTest && permission === 'media' && isTrustedOrigin(origin, devServer))

  // Defence in depth on top of the CSP: nothing leaves the machine.
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    if (isLocalUrl(details.url, devServer)) return callback({})
    const entry = { url: details.url.slice(0, 200), at: new Date().toISOString() }
    blockedRequests.push(entry)
    log.add({ type: 'network.blocked', data: entry })
    callback({ cancel: true })
  })

  if (devServer) {
    ses.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...details.responseHeaders, 'Content-Security-Policy': [DEV_CSP] }
      callback({ responseHeaders: headers })
    })
  }
}

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (event, url) => {
    if (!isTrustedOrigin(url, devServer)) {
      event.preventDefault()
      log.add({ type: 'navigation.blocked', data: { url: url.slice(0, 200) } })
    }
  })
  contents.on('will-redirect', (event, url) => {
    if (!isTrustedOrigin(url, devServer)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

function trustedSender(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? ''
  return isTrustedOrigin(url, devServer)
}

/** Makes every running part match the settings: servers, links, timers and the FPS lock. */
async function applySettings(): Promise<void> {
  await syncWidget()
  await syncPhone()
  await syncPhoneCamera()
  syncMinuteTimer()
  syncChallenges()
  await syncFpsLock()
  syncAutoStart()
  coach.refresh()
  updater.sync()
}

function registerIpc(): void {
  const handle = <T>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (e, ...args) => {
      if (!trustedSender(e)) throw new Error('Untrusted sender')
      return fn(e, ...args)
    })
  }

  handle(IPC.systemInfo, () => (systemInfo ??= getSystemInfo()))
  handle(IPC.startupMetrics, () => startup)
  handle(IPC.getSettings, () => store.get())
  handle(IPC.updateSettings, async (_e, patch) => {
    const before = store.get().owRank
    const next = store.update(SettingsPatchSchema.parse(patch))
    // Just switched on, or a new BattleTag: read the profile once now.
    if (next.owRank.profile && (!before.profile || before.battleTag !== next.owRank.battleTag || before.platform !== next.owRank.platform)) void checkRank('manual')
    await applySettings()
    return next
  })
  handle(IPC.widgetStatus, () => widget.status())
  handle(IPC.phoneStatus, () => phone?.status() ?? { running: false, url: null, qr: null, error: null })
  handle(IPC.phoneNewCode, () => phone?.newCode() ?? { running: false, url: null, qr: null, error: null })
  handle(IPC.phoneCameraStatus, () => phoneCamera?.status() ?? { running: false, url: null, qr: null, error: null })
  handle(IPC.phoneCameraAnswer, (_e, raw) => {
    const a = PhoneCameraAnswerSchema.parse(raw)
    const done = phoneOffers.get(a.id)
    done?.(a.sdp)
    return done !== undefined
  })
  handle(IPC.copyText, (_e, text) => {
    clipboard.writeText(z.string().max(500).parse(text))
    return true
  })
  handle(IPC.discordStatus, () => discord.getStatus())
  // ---- Twitch (opt-in by signing in; talks only to id.twitch.tv) ----
  handle(IPC.twitchStatus, () => twitch.getStatus())
  handle(IPC.twitchSignIn, () => twitch.signIn())
  handle(IPC.twitchCancel, () => { twitch.cancel(); return twitch.getStatus() })
  handle(IPC.twitchSignOut, () => twitch.signOut())
  handle(IPC.challengeState, () => challengeView())
  handle(IPC.fpsLockStatus, () => owLock.getStatus())
  handle(IPC.coachState, () => coach.view())
  handle(IPC.updateState, () => updater.view())
  handle(IPC.updateCheck, () => updater.checkNow())
  handle(IPC.updateRestart, () => updater.restartNow())
  handle(IPC.coachSnooze, () => coach.input({ type: 'snooze' }))
  handle(IPC.coachSoundEnd, (_e, game) => coach.soundEnd(GameKeyArg.parse(game)))
  ipcMain.on(IPC.coachSoundCue, (e, game) => {
    if (!trustedSender(e)) return
    const g = GameKeyArg.safeParse(game)
    if (g.success) coach.soundCue(g.data)
  })
  handle(IPC.soundPrints, (_e, game) => prints.get(GameKeyArg.parse(game)))
  handle(IPC.soundPrintLearn, (_e, game, sting) => {
    const p = prints.learn(GameKeyArg.parse(game), sting)
    log.add({ type: 'coach.sound_learned', data: { game, prints: p.map((x) => x.count) } })
    return p
  })
  // "Keep LevelUp running": back to the tray if that's where Quit was clicked.
  // ---- your own sounds: the person picks the file here, so the page never names a path ----
  const pickSound = async (title: string, name: string, extensions: string[], use: (path: string) => SoundPackResult): Promise<SoundPackResult> => {
    let path = E2E ? process.env.READYUP_E2E_SOUND_FILE : undefined
    if (!path) {
      const opts = { title, properties: ['openFile' as const], filters: [{ name, extensions }] }
      const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
      path = res.canceled ? undefined : res.filePaths[0]
    }
    return path ? use(path) : { ok: false, error: null }
  }
  handle(IPC.soundPackGet, () => soundPack.get())
  handle(IPC.soundPackLoad, () => pickSound('Load a sound pack', 'LevelUp sound pack', ['levelup-sounds'], (p) => soundPack.load(p)))
  handle(IPC.soundPick, (_e, raw) => {
    const cue = CueSchema.parse(raw)
    return pickSound('Choose a sound', 'Sounds', ['wav', 'mp3', 'ogg', 'flac'], (p) => soundPack.addClip(cue, p))
  })
  handle(IPC.soundClear, (_e, raw, lastOnly) => soundPack.clear(CueSchema.nullable().parse(raw), lastOnly === true))

  handle(IPC.quitKeep, () => {
    log.add({ type: 'app.quit_kept', data: {} })
    if (raisedFromTray) mainWindow?.hide()
    raisedFromTray = false
  })
  // The quit guard's hold finished: quit for real.
  handle(IPC.quitConfirm, () => {
    log.add({ type: 'app.quit_confirmed', data: { game: coach.view().game } })
    quitting = true
    setTimeout(() => app.quit(), 0)
  })
  handle(IPC.coachNotOver, () => {
    log.add({ type: 'coach.not_over', data: {} })
    const v = coach.input({ type: 'not_over' })
    // Out of the way, so the game comes back.
    if (!E2E) stepAside()
    return v
  })
  handle(IPC.coachSetDone, (_e, skipped) => {
    const wasGame = coach.view().mode === 'game'
    const v = coach.input({ type: z.boolean().parse(skipped) ? 'set_skipped' : 'set_done' })
    log.add({ type: 'coach.set_done', data: { mode: v.mode, skipped } })
    // Skipped: straight back to the game. A finished set shows its moment first, then asks for coachBack.
    if (skipped && wasGame && !E2E) stepAside()
    return v
  })
  // The finish moment is over: out of the way, so whatever you were doing before the alarm comes back.
  handle(IPC.coachBack, () => {
    log.add({ type: 'coach.back', data: {} })
    if (!E2E) stepAside()
  })
  ipcMain.on(IPC.coachBusy, (e, busy) => {
    if (trustedSender(e)) coach.input({ type: 'busy', busy: busy === true })
  })
  // ---- Overwatch rank (typed in, or read from the player's own public profile when switched on) ----
  handle(IPC.rankState, () => rankView())
  handle(IPC.rankSetManual, (_e, raw) => {
    const r = ManualRankSchema.parse(raw)
    rank.setManual(r)
    log.add({ type: 'rank.manual', data: { role: r.role, tier: r.tier, division: r.division } })
    return rankView()
  })
  handle(IPC.rankCheck, () => checkRank('manual'))
  handle(IPC.rankNewSeason, () => { rank.newSeason(); return rankView() })
  handle(IPC.challengeSkip, () => { challenges.skipHead(); return challengeView() })
  handle(IPC.challengeComplete, (_e, id) => {
    if (challenges.getState().queue[0]?.id === z.string().max(80).parse(id)) challenges.completeHead()
    return challengeView()
  })
  handle(IPC.challengeReset, () => { lastVerdict = null; challenges.reset(); return challengeView() })
  handle(IPC.twitchOpenActivate, async () => {
    if (E2E) return true
    await shell.openExternal(TWITCH_ACTIVATE_URL)
    return true
  })

  // ---- highlight videos (opt-in; clips encrypted, videos in the user's own folder, nothing sent) ----
  handle(IPC.highlightsState, () => highlights.view())
  handle(IPC.highlightsAdd, (_e, bytes, clip) => {
    if (store.get().highlights.enabled !== true) return false
    const ok = highlights.add(bytes, clip, Date.now())
    log.add({ type: 'highlights.clip', data: { ok } })
    return ok
  })
  handle(IPC.highlightsRead, (_e, id) => highlights.read(z.string().max(32).parse(id)))
  handle(IPC.highlightsFinish, (_e, bytes, raw): HighlightsView | null => {
    if (store.get().highlights.enabled !== true) return null
    const folder = (E2E && process.env.READYUP_E2E_EXPORT_DIR) || join(app.getPath('videos'), 'LevelUp')
    const video = highlights.finish(bytes, NewHighlightVideoSchema.parse(raw), folder, Date.now())
    if (!video) return null
    log.add({ type: 'highlights.made', data: { key: video.key, soFar: video.soFar } })
    if (!mainWindow?.isFocused() && Notification.isSupported() && !E2E) {
      const n = new Notification({ title: `Your ${video.title} video is ready`, body: 'Made on this PC from your own sets. Click to watch it.', silent: true })
      n.on('click', focusMain)
      n.show()
    }
    return highlights.view()
  })
  handle(IPC.highlightsVideo, (_e, id) => {
    const path = highlights.videoPath(z.string().max(80).parse(id))
    return path ? readFileSync(path) : null
  })
  handle(IPC.highlightsReveal, (_e, id) => {
    const path = highlights.videoPath(z.string().max(80).parse(id))
    if (path && !E2E) shell.showItemInFolder(path)
    return path !== null
  })
  handle(IPC.highlightsDeleteClips, () => {
    highlights.removeClips()
    log.add({ type: 'highlights.clips_deleted', data: {} })
    return highlights.view()
  })

  // ---- flex check (opt-in, encrypted, local only) ----
  const flexView = (e: FlexEntry): FlexEntryView => ({ id: e.id, takenAt: e.takenAt, late: e.late, shot: e.shot })
  handle(IPC.flexList, () => ({ available: flex.available(), entries: flex.list().map(flexView) }))
  handle(IPC.flexRead, (_e, id) => {
    const jpeg = flex.read(z.string().max(32).parse(id))
    return jpeg ? `data:image/jpeg;base64,${jpeg.toString('base64')}` : null
  })
  handle(IPC.flexSave, (_e, raw, late): FlexSaveResult => {
    const { enabled, salt } = store.get().flexCheck
    if (!enabled) return { ok: false, reason: 'off' }
    if (!flex.available()) return { ok: false, reason: 'unavailable' }
    const jpeg = decodeFlexJpeg(raw)
    if (!jpeg) return { ok: false, reason: 'invalid' }
    const now = Date.now()
    // Main picks the shot from today's plan, so the label on the photo is always what was asked for.
    const plan = flexPlan(now, salt, flex.list().map((x) => x.takenAt))
    if (plan.done) return { ok: false, reason: 'done_today' }
    try {
      const entry = flex.save(jpeg, now, late === true, plan.shot.id)
      log.add({ type: 'flex.saved', data: { late: entry.late, shot: entry.shot } })
      return { ok: true, entry: flexView(entry) }
    } catch {
      return { ok: false, reason: 'error' }
    }
  })
  handle(IPC.flexDelete, (_e, id) => flex.remove(z.string().max(32).parse(id)))
  handle(IPC.flexDeleteAll, (_e, confirm) => {
    if (confirm !== FLEX_DELETE_ALL_PHRASE) return false
    flex.removeAll()
    log.add({ type: 'flex.deleted_all', data: {} })
    return true
  })
  handle(IPC.shareCardCopy, async (_e, raw) => {
    const png = decodeCardPng(raw)
    if (!png) return false
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
    log.add({ type: 'share.copied', data: { bytes: png.length } })
    return true
  })
  handle(IPC.shareCardSave, async (_e, raw, kind): Promise<ExportResult> => {
    const png = decodeCardPng(raw)
    if (!png) return { ok: false, reason: 'error', message: 'That card could not be saved.' }
    const name = cardFileName(kind, new Date())
    let target: string
    if (E2E && process.env.READYUP_E2E_EXPORT_DIR) {
      mkdirSync(process.env.READYUP_E2E_EXPORT_DIR, { recursive: true })
      target = join(process.env.READYUP_E2E_EXPORT_DIR, name)
    } else {
      const res = await dialog.showSaveDialog(mainWindow ?? new BrowserWindow({ show: false }), {
        title: 'Save share card', defaultPath: join(app.getPath('pictures'), name), filters: [{ name: 'PNG image', extensions: ['png'] }]
      })
      if (res.canceled || !res.filePath) return { ok: false, reason: 'cancelled' }
      target = res.filePath
    }
    writeFileAtomic(target, png)
    log.add({ type: 'share.saved', data: { bytes: png.length } })
    return { ok: true, path: target, bytes: png.length }
  })
  // Only the clip main itself just wrote can be shown in its folder; the renderer never names a path.
  let lastClip: string | null = null
  handle(IPC.recapSave, async (_e, raw, week): Promise<ExportResult> => {
    const clip = decodeRecapClip(raw)
    if (!clip) return { ok: false, reason: 'error', message: 'That clip could not be saved.' }
    const name = clipFileName(week, clip.ext, new Date())
    let target: string
    if (E2E && process.env.READYUP_E2E_EXPORT_DIR) {
      mkdirSync(process.env.READYUP_E2E_EXPORT_DIR, { recursive: true })
      target = join(process.env.READYUP_E2E_EXPORT_DIR, name)
    } else {
      const res = await dialog.showSaveDialog(mainWindow ?? new BrowserWindow({ show: false }), {
        title: 'Save weekly recap', defaultPath: join(app.getPath('videos'), name),
        filters: [{ name: clip.ext === 'mp4' ? 'MP4 video' : 'WebM video', extensions: [clip.ext] }]
      })
      if (res.canceled || !res.filePath) return { ok: false, reason: 'cancelled' }
      target = res.filePath
    }
    writeFileAtomic(target, clip.buf)
    lastClip = target
    log.add({ type: 'recap.saved', data: { bytes: clip.buf.length, ext: clip.ext } })
    return { ok: true, path: target, bytes: clip.buf.length }
  })
  handle(IPC.recapReveal, () => {
    if (!lastClip || !existsSync(lastClip)) return false
    if (!E2E) shell.showItemInFolder(lastClip)
    return true
  })
  ipcMain.on(IPC.widgetState, (e, raw) => {
    if (!trustedSender(e)) return
    const parsed = WidgetStateSchema.safeParse(raw)
    if (!parsed.success) return
    if (widget.status().running) widget.push(parsed.data)
    phone?.push(parsed.data)
    if (store.get().discordPresence) discord.update(activityFor(parsed.data))
  })

  ipcMain.on(IPC.log, (e, raw) => {
    if (!trustedSender(e)) return
    const parsed = LogEventSchema.safeParse(raw)
    if (!parsed.success || JSON.stringify(parsed.data).length > 16_384) return
    log.add(parsed.data)
  })

  handle(IPC.exportLog, async (_e, raw): Promise<ExportResult> => {
    const parsed = ExportPayloadSchema.safeParse(raw)
    if (!parsed.success) return { ok: false, reason: 'error', message: 'Invalid export request' }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const name = `ready-up-diagnostics-${stamp}.json`
    let target: string | undefined
    if (E2E && process.env.READYUP_E2E_EXPORT_DIR) {
      mkdirSync(process.env.READYUP_E2E_EXPORT_DIR, { recursive: true })
      target = join(process.env.READYUP_E2E_EXPORT_DIR, name)
    } else {
      const res = await dialog.showSaveDialog(mainWindow ?? new BrowserWindow({ show: false }), {
        title: 'Export diagnostics log',
        defaultPath: join(app.getPath('documents'), name),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (res.canceled || !res.filePath) return { ok: false, reason: 'cancelled' }
      target = res.filePath
    }
    try {
      const doc = buildExport({ payload: parsed.data, system: await (systemInfo ??= getSystemInfo()), startup, settings: store.get(), events: log.all() })
      const text = JSON.stringify(doc, null, 2)
      writeFileAtomic(target, text)
      log.add({ type: 'log.exported', data: { bytes: text.length } })
      return { ok: true, path: target, bytes: text.length }
    } catch (err) {
      return { ok: false, reason: 'error', message: (err as Error).message }
    }
  })

  handle(IPC.runtimeConfig, () => runtime)
  handle(IPC.openStartupSettings, async () => {
    if (process.platform !== 'win32' || E2E) return false
    await shell.openExternal(STARTUP_SETTINGS_URI)
    return true
  })

  // ---- sessions and history ----
  handle(IPC.historyList, () => history.list())
  handle(IPC.historyAdd, (_e, record) => history.add(SessionRecordSchema.parse(record)))
  handle(IPC.historyAddMatch, (_e, id, match) => history.addMatch(z.string().max(64).parse(id), MatchSchema.parse(match)))
  handle(IPC.activeLoad, () => active.load())
  handle(IPC.activeSave, (_e, a) => active.save(a))
  handle(IPC.activeClear, () => active.clear())

  handle(IPC.historyExport, async (): Promise<ExportResult> => {
    const name = `ready-up-history-${new Date().toISOString().slice(0, 10)}.json`
    let target: string
    if (E2E && process.env.READYUP_E2E_EXPORT_DIR) {
      mkdirSync(process.env.READYUP_E2E_EXPORT_DIR, { recursive: true })
      target = join(process.env.READYUP_E2E_EXPORT_DIR, name)
    } else {
      const res = await dialog.showSaveDialog(mainWindow ?? new BrowserWindow({ show: false }), {
        title: 'Export your history', defaultPath: join(app.getPath('documents'), name), filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (res.canceled || !res.filePath) return { ok: false, reason: 'cancelled' }
      target = res.filePath
    }
    const text = history.exportJson()
    writeFileAtomic(target, text)
    return { ok: true, path: target, bytes: text.length }
  })

  handle(IPC.deleteAllData, async (_e, confirm) => {
    if (confirm !== 'DELETE') throw new Error('Deletion needs confirmation')
    history.clear()
    active.clear()
    flex.removeAll()
    highlights.removeAll()
    prints.clear()
    soundPack.clear(null)
    rankStore.clear()
    // Forgets the sign-in on this PC at once; telling Twitch to cancel it needs the internet, so nothing waits for that.
    void twitch.signOut()
    const fresh = store.reset()
    // Puts Overwatch's own frame rate back, and closes the widget, phone and Discord links.
    await applySettings()
    phone?.newCode()
    wipeLeftovers(app.getPath('userData'), migration?.kind === 'failed' || !migration ? null : legacyDir(migration.dir))
    log.clear()
    log.add({ type: 'data.deleted', data: {} })
    return fresh
  })

  // ---- games ----
  handle(IPC.gamesPick, () => pickShortcut(mainWindow))
  handle(IPC.gamesDetect, async (): Promise<DetectGamesResult> => {
    const found = await detectGames(E2E ? process.env.READYUP_E2E_INSTALL_FACTS || undefined : undefined)
    const { games, added } = mergeDetected(store.get().games, found, randomUUID)
    const settings = store.update({ games, gamesScanned: true })
    log.add({ type: 'games.detected', data: { found: found.length, added: added.length } })
    return { added, found: found.length, settings }
  })
  handle(IPC.gamesValidate, (_e, raw) => {
    const game = GameSchema.safeParse(raw)
    return game.success ? validateGame(game.data) : { ok: false, error: 'Fill in a name and a shortcut or link.' }
  })
  handle(IPC.gamesLaunch, async (_e, gameId, sessionId): Promise<LaunchResult> => {
    const id = z.string().max(64).parse(gameId)
    const sid = z.string().max(64).nullable().parse(sessionId ?? null)
    const game = store.get().games.find((g) => g.id === id)
    if (!game) return { ok: false, error: 'That game isn\'t set up any more. Add it again in Settings → Games.' }
    let capped: number | undefined
    if (isOverwatch(game) && store.get().fpsLock.overwatch) {
      // Earned = this ready check finished with the set done, not skipped. Anything else launches capped.
      const rec = sid ? history.list().find((r) => r.id === sid) : undefined
      const earned = Boolean(rec && rec.status === 'ready' && rec.move.override === null)
      if (await owLock.beforeLaunch(earned)) capped = store.get().fpsLock.fps
    }
    const res = await launchGame(game)
    log.add({ type: 'game.launch', data: { ok: res.ok, kind: game.kind, ...(capped ? { capped } : {}), ...(res.ok ? {} : { error: res.error }) } })
    if (sid) history.addLaunch(sid, { at: Date.now(), gameId: game.id, gameName: game.name, ok: res.ok })
    return res.ok && capped ? { ok: true, capped } : res
  })

  handle(IPC.notify, (_e, title, body) => {
    const t = z.string().max(80).parse(title)
    const b = z.string().max(200).parse(body)
    if (!Notification.isSupported()) return false
    new Notification({ title: t, body: b, silent: false }).show()
    return true
  })

  handle(IPC.openCameraSettings, async () => {
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:privacy-webcam')
      return true
    }
    if (process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Camera')
      return true
    }
    return false
  })
}

function createWindow(): void {
  // Open where the window was last time, as long as that spot still exists on a connected display.
  const stateFile = join(app.getPath('userData'), 'window-state.json')
  const place = placeWindow(readWindowState(stateFile), screen.getAllDisplays().map((d) => d.workArea), screen.getPrimaryDisplay().workArea)
  const win = new BrowserWindow({
    x: place.x,
    y: place.y,
    width: place.width,
    height: place.height,
    minWidth: Math.min(MIN_SIZE.width, place.width),
    minHeight: Math.min(MIN_SIZE.height, place.height),
    show: false,
    backgroundColor: '#0A1509',
    title: 'LevelUp',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  })
  maximizeOnShow = place.maximized
  // Windows signing out, restarting, or the Store closing LevelUp to update it: let it go, never hide to the tray.
  // (Electron skips before-quit in these cases on Windows.)
  win.on('session-end', () => {
    quitting = true
  })
  win.on('close', (e) => {
    try {
      const state: WindowState = { ...win.getNormalBounds(), maximized: maximizeOnShow || win.isMaximized() }
      writeFileAtomic(stateFile, JSON.stringify(state))
    } catch {
      /* the window just opens at the default size next time */
    }
    // With a tray, closing hides LevelUp so it can still notice games and time your sets. Quit from the tray.
    if (tray && !quitting) {
      e.preventDefault()
      win.hide()
      // In the tray with nothing going on: a good moment for a downloaded update.
      updater?.installIfQuiet()
    } else if (!quitting) {
      // No tray: closing the window would quit, so it asks first.
      e.preventDefault()
      requestQuit()
    }
  })
  // F11 switches full screen, as in most Windows apps. (The packaged app has no menu to do it.)
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11' && !input.control && !input.alt && !input.meta) {
      event.preventDefault()
      win.setFullScreen(!win.isFullScreen())
    }
  })
  mainWindow = win
  win.once('ready-to-show', () => {
    startup.windowReadyMs = Date.now() - processStart
    log.add({ type: 'app.window_ready', data: { ms: startup.windowReadyMs } })
    // Hidden at sign-in, except until setup is done: nobody should install LevelUp and never see it.
    if (process.env.READYUP_HIDDEN !== '1' && (!startedHidden || !store.get().onboarded)) showWindow(win)
  })
  win.webContents.on('render-process-gone', (_e, details) => log.add({ type: 'renderer.gone', data: { reason: details.reason } }))
  win.on('unresponsive', () => { pageStuck = true })
  win.on('responsive', () => { pageStuck = false })
  win.on('closed', () => {
    mainWindow = null
  })
  void win.loadURL(devServer ?? `${APP_ORIGIN}/index.html`)
}

app.whenReady().then(() => {
  if (restoreOnly) return
  if (app.isPackaged) Menu.setApplicationMenu(null)
  handleAppProtocol(join(__dirname, '../renderer'))
  hardenSession()
  const warn = (message: string): void => log.add({ type: 'storage.warning', data: { message } })
  if (migration?.kind === 'migrated') log.add({ type: 'storage.migrated', data: { files: migration.files } })
  if (migration?.kind === 'failed') warn(`Couldn't move your data to the LevelUp folder, so it stays where it was: ${migration.error}`)
  store = new SettingsStore(app.getPath('userData'), warn)
  if (leaveAtStartupLaunch({ distribution, startedHidden, autoStart: store.get().autoStart, onboarded: store.get().onboarded })) {
    log.add({ type: 'app.startup_declined', data: {} })
    app.quit()
    return
  }
  history = new HistoryStore(app.getPath('userData'), warn)
  active = new ActiveSessionStore(app.getPath('userData'), warn)
  flex = new FlexStore(app.getPath('userData'), flexProtector)
  highlights = new HighlightStore(app.getPath('userData'), flexProtector)
  highlights.prune(Date.now())
  twitch = new TwitchAuth(
    twitchClientId(),
    app.getPath('userData'),
    flexProtector,
    (E2E && process.env.READYUP_E2E_TWITCH_BASE) || TWITCH_HOST,
    fetch,
    (type, data) => {
      log.add({ type, data })
      if (type === 'twitch.signed_in' || type === 'twitch.signed_out') syncChallenges()
    }
  )
  owLock = new OverwatchLock({
    ...overwatchFiles(),
    listProcesses: E2E ? async () => (process.env.READYUP_E2E_PROCESSES && existsSync(process.env.READYUP_E2E_PROCESSES) ? readFileSync(process.env.READYUP_E2E_PROCESSES, 'utf8').split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean) : []) : undefined,
    pollMs: E2E ? 200 : undefined,
    onChange: (status, closed) => {
      mainWindow?.webContents.send(IPC.fpsLockEvent, { status, closed })
      if (closed && !mainWindow?.isFocused() && Notification.isSupported()) {
        new Notification({ title: 'Overwatch closed', body: 'Your next game is locked at ' + store.get().fpsLock.fps + ' FPS. Do a ready check to earn it back.' }).show()
      }
    },
    onEvent: (type, data) => log.add({ type, data })
  })
  prints = new SoundPrintStore(app.getPath('userData'))
  soundPack = new SoundPackStore(app.getPath('userData'))
  rankStore = new RankStore(app.getPath('userData'), warn)
  const owProfileHost = (E2E && process.env.READYUP_E2E_OW_PROFILE_BASE) || OW_PROFILE_HOST
  rank = new RankService({
    store: rankStore,
    records: () => history.list(),
    profile: () => {
      const o = store.get().owRank
      return { enabled: o.profile, battleTag: o.battleTag ? parseBattleTag(o.battleTag) : null, platform: o.platform }
    },
    fetchRanks: (tag) => fetchProfileRanks(tag, fetch, owProfileHost),
    onChange: (_file, changes) => mainWindow?.webContents.send(IPC.rankEvent, rankView(changes)),
    onEvent: (type, data) => log.add({ type, data })
  })
  coach = new CoachRunner({
    listProcesses: E2E ? async () => e2eLines(process.env.READYUP_E2E_PROCESSES) : listWindowsProcesses,
    phaseFor: async (game) => {
      if (E2E) {
        const p = e2eLines(process.env.READYUP_E2E_MATCH_PHASE)[0]
        return p === 'menus' || p === 'pregame' || p === 'ingame' ? p : null
      }
      return game === 'valorant' ? valorantMatchPhase() : null
    },
    rules: () => {
      const c = store.get().coach
      if (!E2E) return c
      const mins = (ms: string | undefined, usual: number): number => (ms ? Number(ms) / 60_000 : usual)
      // Tests can't wait 45 minutes, or keep a game open for three before closing it.
      return { ...c, minPlayMs: Number(process.env.READYUP_E2E_MIN_PLAY_MS ?? 0), workMinutes: mins(process.env.READYUP_E2E_WORK_MS, c.workMinutes), playMinutes: mins(process.env.READYUP_E2E_PLAY_MS, c.playMinutes) }
    },
    capture: E2E ? e2eScreens : captureScreens,
    // The first work-loop set comes an hour after the PC starts (tests can pretend it started a while ago).
    bootAt: E2E ? (process.env.READYUP_E2E_BOOT_AGO_MS ? Date.now() - Number(process.env.READYUP_E2E_BOOT_AGO_MS) : undefined) : Date.now() - uptime() * 1000,
    onView: onCoachView,
    onEvent: (type, data) => log.add({ type, data }),
    onLearnSound: (game) => mainWindow?.webContents.send(IPC.coachLearnEvent, game),
    rearmMs: E2E ? 1000 : undefined,
    pollMs: E2E ? { game: 150, idle: 150, screen: 150 } : undefined
  })
  challenges = new TwitchEvents({
    clientId: twitchClientId(),
    token: () => twitch.accessToken(),
    userId: () => twitch.userId(),
    eventsubUrl: (E2E && process.env.READYUP_E2E_EVENTSUB_URL) || undefined,
    helixUrl: (E2E && process.env.READYUP_E2E_HELIX_URL) || undefined,
    onChange: (_state, verdict) => {
      if (verdict) lastVerdict = verdict
      mainWindow?.webContents.send(IPC.challengeEvent, challengeView())
    },
    onEvent: (type, data) => log.add({ type, data })
  })
  const e2eUpdate = E2E ? process.env.READYUP_E2E_UPDATE : undefined
  updater = new UpdateRunner({
    current: app.getVersion(),
    // Packaged Windows builds only (the installer is what updates). Tests use a pretend GitHub.
    supported: e2eUpdate ? true : distribution === 'installer' && !E2E,
    // The Microsoft Store updates its own copies; LevelUp never downloads anything there.
    storeManaged: distribution === 'store',
    enabled: () => store.get().autoUpdate,
    idle: () => {
      const a = active.load()
      const c = coach.view()
      // A window that is still opening isn't "in the tray". A minute in, it isn't coming, and an update may be the cure.
      const opening = startup.windowReadyMs === null && Date.now() - processStart < 60_000
      return !opening && !mainWindow?.isVisible() && (a === null || a.phase === 'ready') && c.mode !== 'game' && !c.ringing
    },
    beforeQuietInstall: () => writeFileAtomic(relaunchHiddenFile, ''),
    createEngine: (events) => {
      const engine: UpdateEngine = e2eUpdate
        ? createFakeEngine(e2eUpdate, events, () => log.add({ type: 'update.installed_for_test', data: {} }))
        : createElectronEngine(events, (url) => log.add({ type: 'network.blocked', data: { url, at: new Date().toISOString() } }))
      // Installing closes LevelUp for real, not to the tray.
      return { ...engine, install: () => { if (!e2eUpdate) quitting = true; engine.install() } }
    },
    onView: (v) => mainWindow?.webContents.send(IPC.updateEvent, v),
    onEvent: (type, data) => log.add({ type, data }),
    // Tests answer before the window can be up, so an update that arrives mid-start is always covered.
    firstCheckMs: e2eUpdate ? 0 : undefined,
    idlePollMs: e2eUpdate ? 300 : undefined
  })
  phone = new PhoneServer(
    app.getPath('userData'),
    app.isPackaged ? join(process.resourcesPath, 'tray.png') : join(__dirname, '../../build/icon.png'),
    join(__dirname, '../renderer'),
    (type, data) => log.add({ type, data }),
    // Tests run where there may be no home network, so they can name the address the link uses.
    E2E && process.env.READYUP_E2E_PHONE_HOST ? () => [process.env.READYUP_E2E_PHONE_HOST!] : undefined
  )
  const phoneServer = phone
  phoneCamera = new PhoneCameraServer(app.getPath('userData'), {
    keyMatches: (k) => phoneServer.cameraKeyMatches(k),
    tooMany: (from) => phoneServer.tooMany(from),
    pairingKey: () => phoneServer.cameraPairingKey,
    answer: askWindowToAnswer,
    font: () => phoneServer.displayFont(),
    onEvent: (type, data) => log.add({ type, data }),
    addresses: E2E && process.env.READYUP_E2E_PHONE_HOST ? () => [process.env.READYUP_E2E_PHONE_HOST!] : undefined
  })
  registerIpc()
  void syncWidget()
  void syncPhone()
  void syncPhoneCamera()
  syncMinuteTimer()
  syncChallenges()
  void syncFpsLock()
  syncAutoStart()
  createTray()
  coach.start()
  updater.sync()
  void checkRank('start')
  log.add({ type: 'app.start', data: { version: app.getVersion(), packaged: app.isPackaged, hidden: startedHidden } })
  createWindow()
})

app.on('window-all-closed', () => app.quit())

app.on('before-quit', () => {
  quitting = true
  void widget.stop()
  void phone?.stop()
  void phoneCamera?.stop()
  discord.disconnect()
  challenges?.stop()
  owLock?.stop()
  coach?.stop()
  updater?.stop()
  if (rankTimer) clearTimeout(rankTimer)
  globalShortcut.unregisterAll()
  twitch?.dispose()
})

// Packaged-build self-test (READYUP_E2E=1 and READYUP_SELFTEST_OUT set): after the app has run for
// a while, write what happened to a file and quit. Lets us check fuses, asar and app:// serving in
// a real packaged build, where test tooling can't attach.
if (E2E && process.env.READYUP_SELFTEST_OUT) {
  const out = process.env.READYUP_SELFTEST_OUT
  const seconds = Number(process.env.READYUP_SELFTEST_SECONDS ?? '20')
  app.whenReady().then(() => {
    setTimeout(() => {
      writeFileAtomic(out, JSON.stringify({ packaged: app.isPackaged, startup, blockedRequests, events: log.all() }, null, 2))
      app.quit()
    }, seconds * 1000)
  })
}

// Read-only hooks for end-to-end tests (only when READYUP_E2E=1).
if (E2E) {
  Object.assign(globalThis, {
    __readyupTest: {
      blockedRequests: () => [...blockedRequests],
      launches: () => [...testLaunches],
      events: () => log.all(),
      userData: () => app.getPath('userData')
    }
  })
}
