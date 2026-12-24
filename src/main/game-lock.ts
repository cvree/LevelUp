import { existsSync, readFileSync, rmSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { clampCap, readFpsLimit, writeFpsLimit } from '@readyup/session'
import { writeFileAtomic } from './storage'
import { system32 } from './windows-info'

/**
 * Overwatch FPS lock, no admin (cv, 2026-12-16): "if you don't do the stuff it caps your FPS", and "after you play a
 * game you should have to unlock the next game".
 *
 * While the lock is on, Overwatch's own settings file (Documents\Overwatch\Settings\Settings_v0.ini) holds LevelUp's
 * cap whenever the game is closed. Finishing a ready check and launching from LevelUp puts the player's own limit back
 * for that one session; when Overwatch closes, the cap goes back in, so the next game has to be earned again.
 * Skipping the set launches with the cap still in. Turning the lock off restores the player's limit for good.
 *
 * Only the FrameRateCap line changes. The player's original value is saved in userData first, so a crash or reboot
 * can't lose it. LevelUp never touches the game process or its memory: it only reads the process list (no admin).
 */
export const OVERWATCH_EXE = 'overwatch.exe'
const POLL_MS = 5000
/** How long to wait for Overwatch to appear after launch (Battle.net can sit on the Play button). */
const APPEAR_MS = 15 * 60_000

export type LockStatus =
  | { state: 'off' }
  | { state: 'no_file' }
  | { state: 'locked'; fps: number; running: boolean }
  | { state: 'unlocked'; running: boolean }
  | { state: 'error'; message: string }

interface Saved { version: 1; original: number | null; unlocked: boolean }

export interface LockDeps {
  /** Overwatch's Settings_v0.ini. */
  file: string
  /** Where LevelUp keeps the player's original limit. */
  stateFile: string
  listProcesses?: () => Promise<string[]>
  onChange: (status: LockStatus, closed: boolean) => void
  onEvent?: (type: string, data: Record<string, unknown>) => void
  pollMs?: number
  now?: () => number
}

/** Lower-case image names of running processes, via tasklist (Windows, no admin). Empty elsewhere. */
export function listWindowsProcesses(): Promise<string[]> {
  if (process.platform !== 'win32') return Promise.resolve([])
  return new Promise((resolve) => {
    execFile(system32('tasklist.exe'), ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve([])
      resolve(out.split(/\r?\n/).map((l) => /^"([^"]+)"/.exec(l)?.[1]?.toLowerCase()).filter((x): x is string => Boolean(x)))
    })
  })
}

/** Is this game Overwatch? Battle.net's product code for it is "Pro". */
export function isOverwatch(game: { name: string; target: string }): boolean {
  return /battlenet:\/\/pro\b/i.test(game.target) || /overwatch/i.test(game.target) || /overwatch/i.test(game.name)
}

export class OverwatchLock {
  private enabled = false
  private fps = 20
  private status: LockStatus = { state: 'off' }
  private timer: NodeJS.Timeout | null = null
  private watchStarted = 0
  private seen = false

  constructor(private readonly d: LockDeps) {}

  getStatus(): LockStatus { return this.status }

  /** Call at startup and whenever the setting changes. */
  async sync(enabled: boolean, fps: number): Promise<LockStatus> {
    this.enabled = enabled
    this.fps = clampCap(fps)
    if (!enabled) {
      this.stopWatch()
      // Overwatch rewrites this file from memory when it exits, so a limit put back while it runs would be lost and
      // the cap would stay for good. Wait for it to close.
      if (this.load() && await this.running()) this.startWatch(true)
      else this.restoreForGood()
      return this.set({ state: 'off' })
    }
    if (!existsSync(this.d.file)) return this.set({ state: 'no_file' })
    const running = await this.running()
    const saved = this.load()
    if (running) {
      // Never write while the game is open (it rewrites the file on exit). Re-lock once it closes.
      this.startWatch(true)
      return this.set(saved?.unlocked ? { state: 'unlocked', running } : { state: 'locked', fps: this.fps, running })
    }
    return this.lock()
  }

  /**
   * Right before LevelUp launches Overwatch. `earned` = the ready check was completed without skipping the set.
   * Returns true when the game will run capped.
   */
  async beforeLaunch(earned: boolean): Promise<boolean> {
    if (!this.enabled || !existsSync(this.d.file)) return false
    if (await this.running()) return this.status.state === 'locked'
    if (earned) {
      const saved = this.load()
      const original = saved ? saved.original : readFpsLimit('overwatch', this.read())
      const ok = this.writeLimit(original)
      if (!ok) return true
      this.save({ version: 1, original, unlocked: true })
      this.d.onEvent?.('fpslock.unlocked', {})
      this.set({ state: 'unlocked', running: false })
    } else {
      this.lock()
      this.d.onEvent?.('fpslock.capped_launch', { fps: this.fps })
    }
    this.startWatch(false)
    return !earned
  }

  /** Uninstalling: the cap has to go back now, because nothing will be here to do it later. */
  restoreNow(): void {
    this.stopWatch()
    this.restoreForGood()
  }

  stop(): void { this.stopWatch() }

  // ---------------------------------------------------------------- internals

  private set(s: LockStatus, closed = false): LockStatus {
    this.status = s
    this.d.onChange(s, closed)
    return s
  }

  private read(): string {
    return readFileSync(this.d.file, 'utf8')
  }

  private load(): Saved | null {
    if (!existsSync(this.d.stateFile)) return null
    try {
      const v = JSON.parse(readFileSync(this.d.stateFile, 'utf8')) as Saved
      return v.version === 1 && (v.original === null || typeof v.original === 'number') ? v : null
    } catch {
      return null
    }
  }

  private save(s: Saved): void { writeFileAtomic(this.d.stateFile, JSON.stringify(s)) }

  private writeLimit(fps: number | null): boolean {
    try {
      const next = writeFpsLimit('overwatch', this.read(), fps === null ? null : fps)
      if (next === null) { this.set({ state: 'error', message: "Overwatch's settings file doesn't look like we expected, so LevelUp left it alone." }); return false }
      writeFileAtomic(this.d.file, next)
      return true
    } catch (e) {
      this.set({ state: 'error', message: `Couldn't change Overwatch's settings: ${(e as Error).message}` })
      return false
    }
  }

  /** Puts the cap in, saving the player's own limit the first time. */
  private lock(): LockStatus {
    let saved = this.load()
    if (!saved) {
      saved = { version: 1, original: readFpsLimit('overwatch', this.read()), unlocked: false }
      this.save(saved)
    }
    if (!this.writeLimit(this.fps)) return this.status
    if (saved.unlocked) this.save({ ...saved, unlocked: false })
    return this.set({ state: 'locked', fps: this.fps, running: false })
  }

  private restoreForGood(): void {
    const saved = this.load()
    if (!saved) return
    if (existsSync(this.d.file) && this.writeLimit(saved.original) === false) return
    rmSync(this.d.stateFile, { force: true })
    this.d.onEvent?.('fpslock.restored', {})
  }

  private async running(): Promise<boolean> {
    const list = await (this.d.listProcesses ?? listWindowsProcesses)()
    return list.includes(OVERWATCH_EXE)
  }

  private startWatch(alreadySeen: boolean): void {
    this.stopWatch()
    this.seen = alreadySeen
    this.watchStarted = (this.d.now ?? Date.now)()
    this.timer = setInterval(() => void this.poll(), this.d.pollMs ?? POLL_MS)
  }

  private stopWatch(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async poll(): Promise<void> {
    const up = await this.running()
    if (up) {
      if (!this.seen) {
        this.seen = true
        const s = this.status
        if (s.state === 'locked' || s.state === 'unlocked') this.set({ ...s, running: true })
      }
      return
    }
    if (!this.seen && (this.d.now ?? Date.now)() - this.watchStarted < APPEAR_MS) return
    this.stopWatch()
    // The game closed (or never opened). If this was an earned session, keep any limit the player chose in-game.
    const saved = this.load()
    if (saved?.unlocked && existsSync(this.d.file)) {
      const now = readFpsLimit('overwatch', this.read())
      if (now !== this.fps) this.save({ ...saved, original: now })
    }
    // Switched off while the game was open: hand the limit back now, and leave it there.
    if (!this.enabled) return this.restoreForGood()
    const wasSeen = this.seen
    this.lock()
    this.d.onEvent?.('fpslock.game_closed', { seen: wasSeen })
    if (wasSeen) this.set(this.status, true)
  }
}
