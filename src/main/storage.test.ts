import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_ROUTINE, markReady, newSession, toRecord } from '@readyup/session'
import { ActiveSessionStore, HistoryStore, SettingsStore } from './storage'
import { DEFAULT_SETTINGS, SettingsPatchSchema } from '../shared/ipc'

const dir = (): string => mkdtempSync(join(tmpdir(), 'readyup-store-'))
const T0 = Date.UTC(2026, 9, 14, 9)

describe('settings storage', () => {
  it('starts from defaults and persists updates across instances', () => {
    const d = dir()
    const a = new SettingsStore(d)
    expect(a.get().onboarded).toBe(false)
    expect(a.get().routine).toEqual({ focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: null })
    a.update({ camera: { deviceId: 'abc', label: 'USB Camera' }, mirror: false, onboarded: true })
    const b = new SettingsStore(d).get()
    expect(b.camera).toEqual({ deviceId: 'abc', label: 'USB Camera' })
    expect(b.onboarded).toBe(true)
    expect(readdirSync(d).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })
  it('an unrelated change never resets switches that have defaults (viewer challenges, FPS lock)', () => {
    const s = new SettingsStore(dir())
    s.update(SettingsPatchSchema.parse({ fpsLock: { overwatch: true, fps: 15 }, challenges: { ...DEFAULT_SETTINGS.challenges, enabled: true } }))
    const next = s.update(SettingsPatchSchema.parse({ dailyQuota: 50 }))
    expect(next.fpsLock).toEqual({ overwatch: true, fps: 15 })
    expect(next.challenges.enabled).toBe(true)
  })
  it('migrates version 2 settings to 4, keeping every choice and adding the default daily quota', () => {
    const d = dir()
    const v2 = { version: 2, camera: { deviceId: 'x', label: 'Cam' }, mirror: false, onboarded: true,
      routine: { focusMinutes: 15, exerciseId: 'squat', reps: 20, gameId: 'g1' },
      games: [{ id: 'g1', name: 'Overwatch 2', kind: 'url', target: 'battlenet://Pro' }], motion: 'reduced', sound: true, lastSetupOkAt: 5 }
    writeFileSync(join(d, 'settings.json'), JSON.stringify(v2))
    const s = new SettingsStore(d).get()
    const { sound: _s, ...kept } = v2
    expect(s).toEqual({ ...kept, version: 4, dailyQuota: 30, streamWidget: { enabled: false, port: 47820 }, discordPresence: false, flexCheck: { enabled: false, salt: 0 }, quotaNudge: { enabled: false, hour: 19 }, challenges: DEFAULT_SETTINGS.challenges, fpsLock: { overwatch: false, fps: 20 }, autoStart: true, gamesScanned: false, coach: DEFAULT_SETTINGS.coach, autoUpdate: true, owRank: DEFAULT_SETTINGS.owRank, phoneView: { enabled: false, port: 47821 }, phoneCamera: { enabled: false, port: 47822 }, voice: true, sfx: DEFAULT_SETTINGS.sfx, highlights: { enabled: null, look: 'camera' } })
    expect(JSON.parse(readFileSync(join(d, 'settings.json'), 'utf8')).dailyQuota).toBe(30)
  })
  it('migrates version 3 settings to 4 with flex check off', () => {
    const d = dir()
    const v3 = { version: 3, camera: null, mirror: true, onboarded: true, routine: { focusMinutes: 25, exerciseId: 'squat', reps: 10, gameId: null },
      games: [], motion: 'system', sound: false, lastSetupOkAt: null, dailyQuota: 50, streamWidget: { enabled: true, port: 47821 }, discordPresence: true }
    writeFileSync(join(d, 'settings.json'), JSON.stringify(v3))
    const { sound: _s, ...kept } = v3
    expect(new SettingsStore(d).get()).toEqual({ ...kept, version: 4, flexCheck: { enabled: false, salt: 0 }, quotaNudge: { enabled: false, hour: 19 }, challenges: DEFAULT_SETTINGS.challenges, fpsLock: { overwatch: false, fps: 20 }, autoStart: true, gamesScanned: false, coach: DEFAULT_SETTINGS.coach, autoUpdate: true, owRank: DEFAULT_SETTINGS.owRank, phoneView: { enabled: false, port: 47821 }, phoneCamera: { enabled: false, port: 47822 }, voice: true, sfx: DEFAULT_SETTINGS.sfx, highlights: { enabled: null, look: 'camera' } })
  })
  it('a version 4 file from before auto-update gets it switched on, and a patch never resets the switch', () => {
    const d = dir()
    const { autoUpdate: _u, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...early, onboarded: true }))
    const s = new SettingsStore(d)
    expect(s.get().autoUpdate).toBe(true)
    expect(s.update(SettingsPatchSchema.parse({ autoUpdate: false })).autoUpdate).toBe(false)
    expect(s.update(SettingsPatchSchema.parse({ dailyQuota: 45 })).autoUpdate).toBe(false)
    expect(() => SettingsPatchSchema.parse({ autoUpdate: null })).toThrow()
  })
  it('a version 4 file from before spoken counting gets it switched on, and a patch never resets the switch', () => {
    const d = dir()
    const { voice: _v, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify(early))
    const s = new SettingsStore(d)
    expect(s.get().voice).toBe(true)
    expect(s.update(SettingsPatchSchema.parse({ voice: false })).voice).toBe(false)
    expect(s.update(SettingsPatchSchema.parse({ dailyQuota: 45 })).voice).toBe(false)
  })
  it('a version 4 file from before sound effects gets them on, unless the coach sounds were switched off; a patch keeps the choice', () => {
    const { sfx: _x, ...early } = DEFAULT_SETTINGS
    const before = (sounds: boolean): SettingsStore => {
      const d = dir()
      writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...early, sound: false, coach: { ...early.coach, sounds } }))
      return new SettingsStore(d)
    }
    expect(before(true).get()).not.toHaveProperty('sound')
    expect(before(true).get().sfx).toEqual({ on: true, volume: 60 })
    const s = before(false)
    expect(s.get().sfx.on).toBe(false)
    s.update(SettingsPatchSchema.parse({ sfx: { on: false, volume: 30 } }))
    expect(s.update(SettingsPatchSchema.parse({ dailyQuota: 45 })).sfx).toEqual({ on: false, volume: 30 })
    expect(() => SettingsPatchSchema.parse({ sfx: { on: true, volume: 400 } })).toThrow()
  })
  it('a version 4 file from before highlight videos never films until asked, and a patch keeps the choice', () => {
    const d = dir()
    const { highlights: _h, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify(early))
    const s = new SettingsStore(d)
    expect(s.get().highlights).toEqual({ enabled: null, look: 'camera' })
    s.update(SettingsPatchSchema.parse({ highlights: { enabled: true, look: 'bones' } }))
    expect(s.update(SettingsPatchSchema.parse({ dailyQuota: 45 })).highlights).toEqual({ enabled: true, look: 'bones' })
  })
  it('fills in viewer challenges, switched off, for a version 4 file written before they existed', () => {
    const d = dir()
    const { challenges: _omit, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...early, dailyQuota: 40 }))
    const s = new SettingsStore(d).get()
    expect(s.dailyQuota).toBe(40)
    expect(s.challenges.enabled).toBe(false)
    expect(s.challenges.allowed).toEqual(['push_up', 'squat'])
  })
  it('a version 4 file from before game detection starts at sign-in and looks for games once', () => {
    const d = dir()
    const { autoStart: _a, gamesScanned: _g, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...early, onboarded: true }))
    const s = new SettingsStore(d)
    expect(s.get()).toMatchObject({ onboarded: true, autoStart: true, gamesScanned: false })
    expect(s.update(SettingsPatchSchema.parse({ gamesScanned: true })).autoStart).toBe(true)
    expect(s.update(SettingsPatchSchema.parse({ autoStart: false })).gamesScanned).toBe(true)
  })
  it('a coach saved before the end-screen check gets it on, with a 10 second countdown, keeping its other choices', () => {
    const d = dir()
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, coach: { enabled: true, everyGames: 2, workLoop: false, workMinutes: 60, sounds: false } }))
    expect(new SettingsStore(d).get().coach).toEqual({ enabled: true, everyGames: 2, ringWithoutGame: false, playMinutes: 45, workMinutes: 60, sounds: false, countdownSeconds: 10, matchScreen: true, matchSound: true, resultReps: { enabled: true, win: 8, loss: 15 }, ringOn: 'games', firstWorkMinutes: 60, handsFree: null })
  })
  it('a file from when the work loop was on by default goes quiet with no game open, and remembers switching it back on', () => {
    const d = dir()
    const { ringWithoutGame: _w, playMinutes: _p, ...early } = DEFAULT_SETTINGS.coach
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, coach: { ...early, everyGames: 2, workLoop: true, workMinutes: 30 } }))
    const s = new SettingsStore(d)
    expect(s.get().coach).toMatchObject({ enabled: true, everyGames: 2, ringWithoutGame: false, playMinutes: 45, workMinutes: 30 })
    s.update(SettingsPatchSchema.parse({ coach: { ...s.get().coach, ringWithoutGame: true } }))
    expect(new SettingsStore(d).get().coach.ringWithoutGame).toBe(true)
  })
  it('a coach saved before "after every loss" keeps its game count, and its first set after start-up comes after an hour', () => {
    const d = dir()
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, coach: { enabled: true, everyGames: 2, workLoop: true, workMinutes: 30, sounds: true, countdownSeconds: 5, matchScreen: true, matchSound: true, resultReps: { enabled: true, win: 8, loss: 15 } } }))
    const c = new SettingsStore(d).get().coach
    expect(c).toMatchObject({ everyGames: 2, ringOn: 'games', workMinutes: 30, firstWorkMinutes: 60, handsFree: null })
  })
  it('a coach saved before "loss = more reps" gets it on (8 for a win, 15 for a loss), keeping its other choices', () => {
    const d = dir()
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, coach: { enabled: true, everyGames: 1, workLoop: true, workMinutes: 45, sounds: true, countdownSeconds: 5, matchScreen: false, matchSound: true } }))
    const c = new SettingsStore(d).get().coach
    expect(c.resultReps).toEqual({ enabled: true, win: 8, loss: 15 })
    expect(c.countdownSeconds).toBe(5)
    expect(c.matchScreen).toBe(false)
  })
  it('a version 4 file from before the season track gets Overwatch rank with profile reading off, and keeps it through other changes', () => {
    const d = dir()
    const { owRank: _r, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...early, onboarded: true }))
    const s = new SettingsStore(d)
    expect(s.get().owRank).toEqual({ profile: false, battleTag: null, platform: 'pc', focus: 'best', goal: 'grandmaster' })
    s.update(SettingsPatchSchema.parse({ owRank: { ...DEFAULT_SETTINGS.owRank, profile: true, battleTag: 'Cv-1234' } }))
    expect(s.update(SettingsPatchSchema.parse({ dailyQuota: 45 })).owRank).toMatchObject({ profile: true, battleTag: 'Cv-1234' })
    expect(() => SettingsPatchSchema.parse({ owRank: { ...DEFAULT_SETTINGS.owRank, goal: 'mythic' } })).toThrow()
  })
  it('a version 4 file from before the phone view gets it switched off, and keeps it through other changes', () => {
    const d = dir()
    const { phoneView: _p, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...early, onboarded: true }))
    const s = new SettingsStore(d)
    expect(s.get().phoneView).toEqual({ enabled: false, port: 47821 })
    s.update(SettingsPatchSchema.parse({ phoneView: { enabled: true, port: 47821 } }))
    expect(s.update(SettingsPatchSchema.parse({ dailyQuota: 45 })).phoneView.enabled).toBe(true)
    expect(() => SettingsPatchSchema.parse({ phoneView: { enabled: true, port: 80 } })).toThrow()
  })
  it('a version 4 file from before the phone camera gets it switched off, and keeps it through other changes', () => {
    const d = dir()
    const { phoneCamera: _p, ...early } = DEFAULT_SETTINGS
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ ...early, onboarded: true }))
    const s = new SettingsStore(d)
    expect(s.get().phoneCamera).toEqual({ enabled: false, port: 47822 })
    s.update(SettingsPatchSchema.parse({ phoneCamera: { enabled: true, port: 47822 } }))
    expect(s.update(SettingsPatchSchema.parse({ phoneView: { enabled: true, port: 47821 } })).phoneCamera.enabled).toBe(true)
  })
  it('migrates milestone 1 settings without losing the camera choice', () => {
    const d = dir()
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 1, camera: { deviceId: 'x', label: 'Cam' }, mirror: false }))
    const s = new SettingsStore(d).get()
    expect(s.version).toBe(4)
    expect(s.camera?.label).toBe('Cam')
    expect(s.mirror).toBe(false)
    expect(JSON.parse(readFileSync(join(d, 'settings.json'), 'utf8')).version).toBe(4)
  })
  it('recovers from a corrupted file, keeping a copy and warning', () => {
    const d = dir()
    writeFileSync(join(d, 'settings.json'), '{ not json')
    const warnings: string[] = []
    const s = new SettingsStore(d, (w) => warnings.push(w))
    expect(s.get().camera).toBeNull()
    expect(warnings).toHaveLength(1)
    expect(readdirSync(d).some((f) => f.startsWith('settings.json.corrupt-'))).toBe(true)
  })
  it('rejects unknown or invalid fields and bad games', () => {
    const s = new SettingsStore(dir())
    expect(() => s.update({ mirror: 'yes' } as never)).toThrow()
    expect(() => s.update({ evil: true } as never)).toThrow()
    expect(() => s.update({ games: [{ id: 'g', name: '', kind: 'url', target: 'x' }] })).toThrow()
  })
})

describe('history storage', () => {
  const record = (id: string) => toRecord(markReady(newSession(DEFAULT_ROUTINE, 'Set', T0, id), T0 + 2000), 'ready', T0 + 2000)
  it('adds sessions without duplicates and survives restarts', () => {
    const d = dir()
    const h = new HistoryStore(d)
    h.add(record('a'))
    h.add(record('a'))
    h.add(record('b'))
    expect(new HistoryStore(d).list().map((s) => s.id)).toEqual(['a', 'b'])
  })
  it('records launches and manually logged matches separately', () => {
    const d = dir()
    const h = new HistoryStore(d)
    h.add(record('a'))
    h.addLaunch('a', { at: 1, gameId: 'g', gameName: 'Overwatch 2', ok: true })
    h.addMatch('a', { at: 2, result: 'win' })
    const s = new HistoryStore(d).list()[0]!
    expect(s.launches).toHaveLength(1)
    expect(s.matches).toEqual([{ at: 2, result: 'win' }])
    // Re-saving the session (e.g. after a restart) keeps its launches and matches.
    h.add(record('a'))
    expect(new HistoryStore(d).list()[0]!.matches).toHaveLength(1)
  })
  it('sets aside an unreadable history file instead of deleting it', () => {
    const d = dir()
    writeFileSync(join(d, 'history.json'), '{"version":1,"sessions":[{"bad":true}]}')
    const warnings: string[] = []
    expect(new HistoryStore(d, (w) => warnings.push(w)).list()).toEqual([])
    expect(warnings).toHaveLength(1)
    expect(readdirSync(d).some((f) => f.startsWith('history.json.corrupt-'))).toBe(true)
  })
})

describe('active session storage', () => {
  it('saves, loads and clears', () => {
    const d = dir()
    const s = new ActiveSessionStore(d)
    expect(s.load()).toBeNull()
    s.save({ ...newSession(DEFAULT_ROUTINE, 'x', T0, 'id'), savedAt: T0 })
    expect(s.load()?.id).toBe('id')
    s.clear()
    expect(existsSync(join(d, 'active-session.json'))).toBe(false)
  })
  it('a session saved by the old study timer opens at its set', () => {
    const s = new ActiveSessionStore(dir())
    const a = newSession(DEFAULT_ROUTINE, 'x', T0, 'id')
    s.save({ ...a, phase: 'focus', savedAt: T0 + 5 * 60_000, focus: { ...a.focus, targetMs: 25 * 60_000, runningSince: T0, endedAt: null } })
    expect(s.load()).toMatchObject({ phase: 'move', focus: { runningSince: null, accumulatedMs: 5 * 60_000 } })
  })
})
