import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '../shared/channels'
import type { GameKey } from '@readyup/session'
import type { ReadyUpApi } from './api'
import type { ChallengeView, CoachView, FpsLockEventView, PhoneCameraOffer, RankView, UpdateView } from '../shared/ipc'

// The only bridge between the sandboxed UI and the main process. No Node APIs are exposed.
const api: ReadyUpApi = {
  getSystemInfo: () => ipcRenderer.invoke(IPC.systemInfo),
  getStartupMetrics: () => ipcRenderer.invoke(IPC.startupMetrics),
  getRuntimeConfig: () => ipcRenderer.invoke(IPC.runtimeConfig),
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
  log: (type, data = {}) => ipcRenderer.send(IPC.log, { type, data }),
  exportLog: (payload) => ipcRenderer.invoke(IPC.exportLog, payload),
  openCameraSettings: () => ipcRenderer.invoke(IPC.openCameraSettings),
  openStartupSettings: () => ipcRenderer.invoke(IPC.openStartupSettings),
  notify: (title, body) => ipcRenderer.invoke(IPC.notify, title, body),
  listHistory: () => ipcRenderer.invoke(IPC.historyList),
  saveRecord: (record) => ipcRenderer.invoke(IPC.historyAdd, record),
  addMatch: (sessionId, match) => ipcRenderer.invoke(IPC.historyAddMatch, sessionId, match),
  exportHistory: () => ipcRenderer.invoke(IPC.historyExport),
  deleteAllData: (confirm) => ipcRenderer.invoke(IPC.deleteAllData, confirm),
  loadActiveSession: () => ipcRenderer.invoke(IPC.activeLoad),
  saveActiveSession: (s) => ipcRenderer.invoke(IPC.activeSave, s),
  clearActiveSession: () => ipcRenderer.invoke(IPC.activeClear),
  pickShortcut: () => ipcRenderer.invoke(IPC.gamesPick),
  validateGame: (game) => ipcRenderer.invoke(IPC.gamesValidate, game),
  launchGame: (gameId, sessionId) => ipcRenderer.invoke(IPC.gamesLaunch, gameId, sessionId),
  detectGames: () => ipcRenderer.invoke(IPC.gamesDetect),
  pushWidgetState: (state) => ipcRenderer.send(IPC.widgetState, state),
  widgetStatus: () => ipcRenderer.invoke(IPC.widgetStatus),
  phoneStatus: () => ipcRenderer.invoke(IPC.phoneStatus),
  phoneNewCode: () => ipcRenderer.invoke(IPC.phoneNewCode),
  phoneCameraStatus: () => ipcRenderer.invoke(IPC.phoneCameraStatus),
  onPhoneCameraOffer: (cb) => {
    const listener = (_e: IpcRendererEvent, v: PhoneCameraOffer): void => cb(v)
    ipcRenderer.on(IPC.phoneCameraOffer, listener)
    return () => ipcRenderer.removeListener(IPC.phoneCameraOffer, listener)
  },
  phoneCameraAnswer: (id, sdp) => ipcRenderer.invoke(IPC.phoneCameraAnswer, { id, sdp }),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  discordStatus: () => ipcRenderer.invoke(IPC.discordStatus),
  saveShareCard: (png, kind) => ipcRenderer.invoke(IPC.shareCardSave, png, kind),
  copyShareCard: (png) => ipcRenderer.invoke(IPC.shareCardCopy, png),
  saveRecapClip: (bytes, week) => ipcRenderer.invoke(IPC.recapSave, bytes, week),
  revealRecapClip: () => ipcRenderer.invoke(IPC.recapReveal),
  highlightsState: () => ipcRenderer.invoke(IPC.highlightsState),
  highlightsAdd: (bytes, clip) => ipcRenderer.invoke(IPC.highlightsAdd, bytes, clip),
  highlightsRead: (id) => ipcRenderer.invoke(IPC.highlightsRead, id),
  highlightsFinish: (bytes, video) => ipcRenderer.invoke(IPC.highlightsFinish, bytes, video),
  highlightsVideo: (id) => ipcRenderer.invoke(IPC.highlightsVideo, id),
  highlightsReveal: (id) => ipcRenderer.invoke(IPC.highlightsReveal, id),
  highlightsDeleteClips: () => ipcRenderer.invoke(IPC.highlightsDeleteClips),
  flexList: () => ipcRenderer.invoke(IPC.flexList),
  flexRead: (id) => ipcRenderer.invoke(IPC.flexRead, id),
  flexSave: (jpeg, late) => ipcRenderer.invoke(IPC.flexSave, jpeg, late),
  flexDelete: (id) => ipcRenderer.invoke(IPC.flexDelete, id),
  flexDeleteAll: (confirm) => ipcRenderer.invoke(IPC.flexDeleteAll, confirm),
  twitchStatus: () => ipcRenderer.invoke(IPC.twitchStatus),
  twitchSignIn: () => ipcRenderer.invoke(IPC.twitchSignIn),
  twitchCancel: () => ipcRenderer.invoke(IPC.twitchCancel),
  twitchSignOut: () => ipcRenderer.invoke(IPC.twitchSignOut),
  twitchOpenActivate: () => ipcRenderer.invoke(IPC.twitchOpenActivate),
  challengeState: () => ipcRenderer.invoke(IPC.challengeState),
  challengeSkip: () => ipcRenderer.invoke(IPC.challengeSkip),
  challengeComplete: (id) => ipcRenderer.invoke(IPC.challengeComplete, id),
  challengeReset: () => ipcRenderer.invoke(IPC.challengeReset),
  onChallenge: (cb) => {
    const listener = (_e: IpcRendererEvent, v: ChallengeView): void => cb(v)
    ipcRenderer.on(IPC.challengeEvent, listener)
    return () => ipcRenderer.removeListener(IPC.challengeEvent, listener)
  },
  fpsLockStatus: () => ipcRenderer.invoke(IPC.fpsLockStatus),
  onFpsLock: (cb) => {
    const listener = (_e: IpcRendererEvent, v: FpsLockEventView): void => cb(v)
    ipcRenderer.on(IPC.fpsLockEvent, listener)
    return () => ipcRenderer.removeListener(IPC.fpsLockEvent, listener)
  },
  coachState: () => ipcRenderer.invoke(IPC.coachState),
  onCoach: (cb) => {
    const listener = (_e: IpcRendererEvent, v: CoachView): void => cb(v)
    ipcRenderer.on(IPC.coachEvent, listener)
    return () => ipcRenderer.removeListener(IPC.coachEvent, listener)
  },
  coachSnooze: () => ipcRenderer.invoke(IPC.coachSnooze),
  coachNotOver: () => ipcRenderer.invoke(IPC.coachNotOver),
  onQuitGuard: (cb) => {
    const listener = (_e: IpcRendererEvent, game: unknown): void => { cb(typeof game === 'string' ? game.slice(0, 80) : null) }
    ipcRenderer.on(IPC.quitGuard, listener)
    return () => ipcRenderer.removeListener(IPC.quitGuard, listener)
  },
  quitKeep: () => ipcRenderer.invoke(IPC.quitKeep),
  quitConfirm: () => ipcRenderer.invoke(IPC.quitConfirm),
  onCoachLearn: (cb) => {
    const listener = (_e: IpcRendererEvent, game: GameKey): void => cb(game)
    ipcRenderer.on(IPC.coachLearnEvent, listener)
    return () => ipcRenderer.removeListener(IPC.coachLearnEvent, listener)
  },
  coachSoundEnd: (game) => ipcRenderer.invoke(IPC.coachSoundEnd, game),
  coachSoundCue: (game) => ipcRenderer.send(IPC.coachSoundCue, game),
  soundPrints: (game) => ipcRenderer.invoke(IPC.soundPrints, game),
  soundPrintLearn: (game, sting) => ipcRenderer.invoke(IPC.soundPrintLearn, game, sting),
  soundPack: () => ipcRenderer.invoke(IPC.soundPackGet),
  soundPackLoad: () => ipcRenderer.invoke(IPC.soundPackLoad),
  soundPick: (cue) => ipcRenderer.invoke(IPC.soundPick, cue),
  soundClear: (cue, lastOnly) => ipcRenderer.invoke(IPC.soundClear, cue, lastOnly),
  coachSetDone: (skipped) => ipcRenderer.invoke(IPC.coachSetDone, skipped),
  coachBack: () => ipcRenderer.invoke(IPC.coachBack),
  coachBusy: (busy) => ipcRenderer.send(IPC.coachBusy, Boolean(busy)),
  updateState: () => ipcRenderer.invoke(IPC.updateState),
  onUpdate: (cb) => {
    const listener = (_e: IpcRendererEvent, v: UpdateView): void => cb(v)
    ipcRenderer.on(IPC.updateEvent, listener)
    return () => ipcRenderer.removeListener(IPC.updateEvent, listener)
  },
  updateCheck: () => ipcRenderer.invoke(IPC.updateCheck),
  updateRestart: () => ipcRenderer.invoke(IPC.updateRestart),
  rankState: () => ipcRenderer.invoke(IPC.rankState),
  rankSetManual: (reading) => ipcRenderer.invoke(IPC.rankSetManual, reading),
  rankCheck: () => ipcRenderer.invoke(IPC.rankCheck),
  rankNewSeason: () => ipcRenderer.invoke(IPC.rankNewSeason),
  onRank: (cb) => {
    const listener = (_e: IpcRendererEvent, v: RankView): void => cb(v)
    ipcRenderer.on(IPC.rankEvent, listener)
    return () => ipcRenderer.removeListener(IPC.rankEvent, listener)
  }
}

contextBridge.exposeInMainWorld('readyup', api)
