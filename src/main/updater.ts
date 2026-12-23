import type { UpdateStatus, UpdateView } from '../shared/ipc'

/**
 * Auto-update, the rules. Pure: the real engine (electron-updater) and the tests plug in through `createEngine`.
 *
 * While switched on (the default; Settings → Updates switches it off): look for a new version shortly after start and every few hours, download
 * it in the background, then install it at the first quiet moment (window in the tray, no ready check, no game,
 * no alarm) or when the user presses Restart. It talks to GitHub Releases and nothing else (UPDATE_HOSTS).
 */

/** The only hosts the updater may reach: GitHub's release pages and the file servers its downloads redirect to. */
export const UPDATE_HOSTS: readonly string[] = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']

export function isUpdateHost(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.port === '' && UPDATE_HOSTS.includes(u.hostname)
  } catch {
    return false
  }
}

export interface UpdateEngineEvents {
  checking(): void
  available(version: string): void
  none(): void
  progress(percent: number): void
  downloaded(version: string): void
  error(message: string): void
}

export interface UpdateEngine {
  /** Looks for a newer version and downloads it if there is one. Reports through the events. */
  check(): void
  /** Quits, installs silently and starts LevelUp again. */
  install(): void
  /** Whether a downloaded update installs by itself when LevelUp quits. */
  setInstallOnQuit(on: boolean): void
}

export interface UpdateRunnerDeps {
  current: string
  /** False in development builds and off Windows: there is nothing to update. */
  supported: boolean
  /** The Microsoft Store package: the Store updates it, so LevelUp never looks or downloads by itself. */
  storeManaged?: boolean
  /** The Settings switch (on by default). */
  enabled: () => boolean
  /** True when installing now interrupts nothing. */
  idle: () => boolean
  /** Runs just before a quiet install, so LevelUp comes back the way it was (in the tray). */
  beforeQuietInstall: () => void
  createEngine: (events: UpdateEngineEvents) => UpdateEngine
  onView: (v: UpdateView) => void
  onEvent: (type: string, data: Record<string, unknown>) => void
  now?: () => number
  firstCheckMs?: number
  everyMs?: number
  idlePollMs?: number
}

const HOUR = 3_600_000

/** Turns updater errors into a short line for Settings. Missing releases are not an error: you're up to date. */
export function friendlyUpdateError(message: string): string | null {
  if (/ERR_UPDATER_NO_PUBLISHED_VERSIONS|ERR_UPDATER_CHANNEL_FILE_NOT_FOUND|No published versions|HttpError: 404/i.test(message)) return null
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_NETWORK|ERR_CONNECTION|ERR_TIMED_OUT|ERR_PROXY/i.test(message)) {
    return "Couldn't reach GitHub. LevelUp tries again later."
  }
  if (/sha512|checksum|signature/i.test(message)) return "The download didn't check out, so it was thrown away. LevelUp tries again later."
  return "Couldn't check for updates. LevelUp tries again later."
}

export class UpdateRunner {
  private status: UpdateStatus
  private checkedAt: number | null = null
  private engine: UpdateEngine | null = null
  private first: ReturnType<typeof setTimeout> | null = null
  private every: ReturnType<typeof setInterval> | null = null
  private idlePoll: ReturnType<typeof setInterval> | null = null
  private installing = false
  private readonly now: () => number

  constructor(private readonly d: UpdateRunnerDeps) {
    this.now = d.now ?? Date.now
    this.status = d.storeManaged === true ? { kind: 'store' } : d.supported ? { kind: 'off' } : { kind: 'unsupported' }
  }

  view(): UpdateView {
    return { current: this.d.current, status: this.status, checkedAt: this.checkedAt }
  }

  private on(): boolean {
    return this.d.supported && this.d.storeManaged !== true && this.d.enabled() === true
  }

  /** Call at start and after every settings change. */
  sync(): void {
    if (!this.on()) {
      this.stopTimers()
      this.engine?.setInstallOnQuit(false)
      if (this.d.supported && this.d.storeManaged !== true && this.status.kind !== 'off') this.set({ kind: 'off' })
      return
    }
    if (!this.engine) this.engine = this.d.createEngine(this.events())
    this.engine.setInstallOnQuit(true)
    if (this.status.kind === 'off') this.set({ kind: 'idle' })
    if (!this.every) {
      this.first = setTimeout(() => this.checkNow(), this.d.firstCheckMs ?? 15_000)
      this.every = setInterval(() => this.checkNow(), this.d.everyMs ?? 6 * HOUR)
      this.idlePoll = setInterval(() => this.installIfQuiet(), this.d.idlePollMs ?? 60_000)
    }
  }

  /** Looks now (Settings → Check now, and the timers). Does nothing while a check, download or install is under way. */
  checkNow(): UpdateView {
    if (!this.on() || !this.engine) return this.view()
    const k = this.status.kind
    if (k === 'checking' || k === 'downloading' || k === 'ready') return this.view()
    this.engine.check()
    return this.view()
  }

  /** Restart now to install a downloaded update. */
  restartNow(): boolean {
    if (this.status.kind !== 'ready' || !this.engine || this.installing) return false
    this.installing = true
    this.d.onEvent('update.install', { version: this.status.version, quiet: false })
    this.engine.install()
    return true
  }

  /** Installs a downloaded update if nothing would be interrupted. Also called when the window goes to the tray. */
  installIfQuiet(): boolean {
    if (this.status.kind !== 'ready' || !this.engine || this.installing || !this.on() || !this.d.idle()) return false
    this.installing = true
    this.d.onEvent('update.install', { version: this.status.version, quiet: true })
    this.d.beforeQuietInstall()
    this.engine.install()
    return true
  }

  stop(): void {
    this.stopTimers()
  }

  private stopTimers(): void {
    if (this.first) clearTimeout(this.first)
    if (this.every) clearInterval(this.every)
    if (this.idlePoll) clearInterval(this.idlePoll)
    this.first = this.every = this.idlePoll = null
  }

  private set(s: UpdateStatus): void {
    // A check that was already under way when updates were switched off can still answer: Settings keeps saying off.
    if (s.kind !== 'off' && this.d.supported && this.d.storeManaged !== true && !this.on()) s = { kind: 'off' }
    this.status = s
    this.d.onView(this.view())
  }

  private events(): UpdateEngineEvents {
    return {
      checking: () => this.set({ kind: 'checking' }),
      available: (version) => {
        this.checkedAt = this.now()
        this.d.onEvent('update.available', { version })
        this.set({ kind: 'downloading', version, percent: 0 })
      },
      none: () => {
        this.checkedAt = this.now()
        this.set({ kind: 'idle' })
      },
      progress: (percent) => {
        if (this.status.kind !== 'downloading') return
        const p = Math.max(0, Math.min(100, Math.round(percent)))
        if (p !== this.status.percent) this.set({ ...this.status, percent: p })
      },
      downloaded: (version) => {
        this.d.onEvent('update.downloaded', { version })
        this.set({ kind: 'ready', version })
        this.installIfQuiet()
      },
      error: (message) => {
        this.checkedAt = this.now()
        this.d.onEvent('update.error', { message: message.slice(0, 200) })
        const friendly = friendlyUpdateError(message)
        this.set(friendly ? { kind: 'error', message: friendly } : { kind: 'idle' })
      }
    }
  }
}
