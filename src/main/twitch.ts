import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomic } from './storage'
import type { KeyProtector } from './flex'

/**
 * Twitch sign-in with the OAuth device code flow (no browser inside LevelUp, no client secret, no redirect URI).
 * Talks only to id.twitch.tv. The token is stored encrypted (OS-protected via safeStorage) and never leaves main.
 * Nothing happens until the user presses Sign in. Signing out revokes the token and deletes the file.
 *
 * TWITCH_CLIENT_ID is the registered Twitch application (public client, device code grant).
 */
/** cv's Twitch application "LevelUp Unlock" (public client). A client ID is public by design; there is no secret. */
export const TWITCH_CLIENT_ID = 'fbll6p4qzgvlv5xpvda2sxpo3kbpn8'
export const TWITCH_HOST = 'https://id.twitch.tv'
/** Read channel-point redemptions and chat, for viewer challenges. Nothing that can post or change the channel. */
export const TWITCH_SCOPES = ['channel:read:redemptions', 'user:read:chat']
export const TWITCH_ACTIVATE_URL = 'https://www.twitch.tv/activate'

export type TwitchStatus =
  | { state: 'not_configured' }
  | { state: 'signed_out' }
  | { state: 'waiting'; userCode: string; verificationUri: string; expiresAt: number }
  | { state: 'signed_in'; login: string }
  | { state: 'error'; message: string }

interface StoredToken { accessToken: string; refreshToken: string; expiresAt: number; login: string; userId: string }

type Fetch = typeof fetch
const FILE = 'twitch-token.bin'

export class TwitchAuth {
  private status: TwitchStatus
  private pollTimer: NodeJS.Timeout | null = null
  private token: StoredToken | null = null

  constructor(
    private readonly clientId: string,
    private readonly userData: string,
    private readonly protector: KeyProtector,
    private readonly host: string = TWITCH_HOST,
    private readonly http: Fetch = fetch,
    private readonly onEvent: (type: string, data: Record<string, unknown>) => void = () => undefined
  ) {
    this.token = this.load()
    this.status = !clientId ? { state: 'not_configured' } : this.token ? { state: 'signed_in', login: this.token.login } : { state: 'signed_out' }
  }

  getStatus(): TwitchStatus {
    return this.status
  }

  /** The signed-in broadcaster's numeric Twitch id, or null. */
  userId(): string | null {
    return this.status.state === 'signed_in' ? this.token?.userId ?? null : null
  }

  private form(body: Record<string, string>): RequestInit {
    return { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }
  }

  /** Starts the device code flow. The user enters the code at twitch.tv/activate; we poll until they do. */
  async signIn(): Promise<TwitchStatus> {
    if (!this.clientId) return (this.status = { state: 'not_configured' })
    if (!this.protector.available()) return (this.status = { state: 'error', message: "This PC can't protect the Twitch token, so sign-in is off." })
    this.cancel()
    try {
      const res = await this.http(`${this.host}/oauth2/device`, this.form({ client_id: this.clientId, scopes: TWITCH_SCOPES.join(' ') }))
      if (!res.ok) throw new Error(`Twitch said ${res.status}`)
      const d = (await res.json()) as { device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number }
      const expiresAt = Date.now() + d.expires_in * 1000
      this.status = { state: 'waiting', userCode: d.user_code, verificationUri: d.verification_uri, expiresAt }
      this.onEvent('twitch.code_shown', {})
      this.schedulePoll(d.device_code, Math.max(1, d.interval) * 1000, expiresAt)
    } catch (e) {
      this.status = { state: 'error', message: `Couldn't reach Twitch. ${(e as Error).message}` }
    }
    return this.status
  }

  private schedulePoll(deviceCode: string, interval: number, expiresAt: number): void {
    this.pollTimer = setTimeout(() => void this.poll(deviceCode, interval, expiresAt), interval)
  }

  private async poll(deviceCode: string, interval: number, expiresAt: number): Promise<void> {
    this.pollTimer = null
    if (this.status.state !== 'waiting') return
    if (Date.now() > expiresAt) { this.status = { state: 'error', message: 'The code expired. Try signing in again.' }; return }
    try {
      const res = await this.http(`${this.host}/oauth2/token`, this.form({
        client_id: this.clientId, scopes: TWITCH_SCOPES.join(' '), device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      }))
      const body = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; message?: string }
      if (res.ok && body.access_token && body.refresh_token) {
        const who = await this.validate(body.access_token)
        if (!who) throw new Error('Twitch rejected the new token')
        this.save({ accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000, ...who })
        this.status = { state: 'signed_in', login: who.login }
        this.onEvent('twitch.signed_in', {})
        return
      }
      if (body.message === 'authorization_pending') return this.schedulePoll(deviceCode, interval, expiresAt)
      if (body.message === 'slow_down') return this.schedulePoll(deviceCode, interval + 5000, expiresAt)
      this.status = { state: 'error', message: body.message === 'access_denied' ? 'Sign-in was cancelled on Twitch.' : 'Twitch sign-in failed. Try again.' }
    } catch (e) {
      this.status = { state: 'error', message: `Twitch sign-in failed. ${(e as Error).message}` }
    }
  }

  private async validate(accessToken: string): Promise<{ login: string; userId: string } | null> {
    const res = await this.http(`${this.host}/oauth2/validate`, { headers: { Authorization: `OAuth ${accessToken}` } })
    if (!res.ok) return null
    const v = (await res.json()) as { login?: string; user_id?: string }
    return v.login && v.user_id ? { login: v.login, userId: v.user_id } : null
  }

  /** A valid access token for later features (viewer challenges), refreshing it if it's about to expire. */
  async accessToken(): Promise<string | null> {
    const t = this.token
    if (!t) return null
    if (t.expiresAt - Date.now() > 60_000) return t.accessToken
    const res = await this.http(`${this.host}/oauth2/token`, this.form({ client_id: this.clientId, grant_type: 'refresh_token', refresh_token: t.refreshToken }))
    if (!res.ok) { this.forget(); this.status = { state: 'signed_out' }; this.onEvent('twitch.signed_out', { reason: 'refresh_failed' }); return null }
    const b = (await res.json()) as { access_token: string; refresh_token: string; expires_in?: number }
    // Signed out while Twitch was answering: don't bring the sign-in back.
    if (this.token !== t) return null
    this.save({ ...t, accessToken: b.access_token, refreshToken: b.refresh_token, expiresAt: Date.now() + (b.expires_in ?? 3600) * 1000 })
    return b.access_token
  }

  cancel(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer)
    this.pollTimer = null
    if (this.status.state === 'waiting' || this.status.state === 'error') this.status = this.clientId ? { state: 'signed_out' } : { state: 'not_configured' }
  }

  /** Revokes the token at Twitch (best effort) and deletes it from this PC. */
  async signOut(): Promise<TwitchStatus> {
    this.cancel()
    const t = this.token
    this.forget()
    this.status = this.clientId ? { state: 'signed_out' } : { state: 'not_configured' }
    if (t) {
      try { await this.http(`${this.host}/oauth2/revoke`, this.form({ client_id: this.clientId, token: t.accessToken })) } catch { /* deleted locally anyway */ }
    }
    this.onEvent('twitch.signed_out', {})
    return this.status
  }

  private load(): StoredToken | null {
    const file = join(this.userData, FILE)
    if (!existsSync(file) || !this.protector.available()) return null
    try {
      return JSON.parse(this.protector.unprotect(readFileSync(file)).toString('utf8')) as StoredToken
    } catch {
      return null
    }
  }

  private save(t: StoredToken): void {
    this.token = t
    writeFileAtomic(join(this.userData, FILE), this.protector.protect(Buffer.from(JSON.stringify(t), 'utf8')))
  }

  private forget(): void {
    this.token = null
    rmSync(join(this.userData, FILE), { force: true })
  }

  dispose(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer)
  }
}
