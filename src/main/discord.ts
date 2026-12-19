import { connect, type Socket } from 'node:net'
import type { WidgetState } from '../shared/ipc'

/**
 * Discord Rich Presence over the Discord desktop app's local IPC pipe. Nothing goes over the network from
 * LevelUp: the Discord app on this PC shows the status to friends. Off until the user switches it on, and it
 * only ever sends text (phase, count, level, streak).
 */

/** cv's LevelUp application on the Discord Developer Portal. An application ID is public; there is no secret. */
export const DISCORD_CLIENT_ID = '1582865486675320834'

export interface DiscordActivity {
  details: string
  state: string
  timestamps?: { start?: number; end?: number }
  assets?: { large_image?: string; large_text?: string }
}

export type DiscordStatus = 'off' | 'not_configured' | 'connecting' | 'connected' | 'no_discord'

/** Turns the shared widget state into what friends see on your Discord profile. */
export function activityFor(s: WidgetState, now: number): DiscordActivity {
  const state = `${s.gymRank ? `Gym ${s.gymRank.name} · ` : ''}LV ${s.level}${s.streak > 0 ? ` · ${s.streak}-day streak` : ''} · ${s.quotaReps}/${s.quota} reps today`
  const assets = { large_image: 'levelup', large_text: 'LevelUp' }
  switch (s.phase) {
    case 'focus':
      return { details: 'Focusing', state, assets, ...(s.focusRemainingMs ? { timestamps: { end: Math.round((now + s.focusRemainingMs) / 1000) * 1000 } } : {}) }
    case 'review':
      return { details: 'Focus done, about to move', state, assets }
    case 'move':
      return { details: `${s.exercise} ${s.count}/${s.target}`, state, assets }
    case 'ready':
      return { details: 'Ready. Game unlocked', state, assets }
    default:
      return { details: 'Earning the next game', state, assets }
  }
}

function pipePaths(): string[] {
  if (process.platform === 'win32') return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`)
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || '/tmp'
  return Array.from({ length: 10 }, (_, i) => `${base.replace(/\/$/, '')}/discord-ipc-${i}`)
}

function frame(op: number, payload: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(payload), 'utf8')
  const head = Buffer.alloc(8)
  head.writeInt32LE(op, 0)
  head.writeInt32LE(json.length, 4)
  return Buffer.concat([head, json])
}

export class DiscordPresence {
  private socket: Socket | null = null
  private ready = false
  private pending: DiscordActivity | null = null
  private lastSent = ''
  private nonce = 0
  private status: DiscordStatus = 'off'
  private retry: NodeJS.Timeout | null = null
  private enabled = false

  constructor(
    private readonly clientId: string,
    private readonly paths: () => string[] = pipePaths,
    private readonly onEvent: (type: string, data: Record<string, unknown>) => void = () => {}
  ) {}

  getStatus(): DiscordStatus {
    return this.status
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (!on) return this.disconnect('off')
    if (!this.clientId) {
      this.status = 'not_configured'
      return
    }
    if (!this.socket) void this.connect()
  }

  update(activity: DiscordActivity): void {
    if (!this.enabled || !this.clientId) return
    this.pending = activity
    this.flush()
  }

  private flush(): void {
    if (!this.ready || !this.socket || !this.pending) return
    const json = JSON.stringify(this.pending)
    if (json === this.lastSent) return
    this.lastSent = json
    this.socket.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: this.pending }, nonce: String(++this.nonce) }))
  }

  private async connect(): Promise<void> {
    this.status = 'connecting'
    for (const path of this.paths()) {
      const sock = await new Promise<Socket | null>((resolve) => {
        const s = connect(path)
        s.once('connect', () => resolve(s))
        s.once('error', () => resolve(null))
      })
      if (!sock) continue
      if (!this.enabled) {
        sock.destroy()
        return
      }
      this.socket = sock
      let buf = Buffer.alloc(0)
      sock.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk])
        while (buf.length >= 8) {
          const len = buf.readInt32LE(4)
          if (buf.length < 8 + len) break
          const msg = JSON.parse(buf.subarray(8, 8 + len).toString('utf8')) as { evt?: string }
          buf = buf.subarray(8 + len)
          if (msg.evt === 'READY') {
            this.ready = true
            this.status = 'connected'
            this.onEvent('discord.connected', {})
            this.flush()
          }
        }
      })
      sock.on('close', () => {
        this.socket = null
        this.ready = false
        this.lastSent = ''
        if (this.enabled) this.scheduleRetry()
      })
      sock.on('error', () => sock.destroy())
      sock.write(frame(0, { v: 1, client_id: this.clientId }))
      return
    }
    this.status = 'no_discord'
    this.scheduleRetry()
  }

  /** Discord may not be running yet: look again every 30 seconds while switched on. */
  private scheduleRetry(): void {
    if (this.retry || !this.enabled) return
    this.status = this.status === 'connected' ? 'no_discord' : this.status
    this.retry = setTimeout(() => {
      this.retry = null
      if (this.enabled && !this.socket) void this.connect()
    }, 30_000)
    this.retry.unref?.()
  }

  disconnect(status: DiscordStatus = 'off'): void {
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    this.ready = false
    this.lastSent = ''
    const s = this.socket
    this.socket = null
    s?.destroy()
    this.status = status
  }
}
