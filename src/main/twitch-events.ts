import {
  completeHead, emptyChallengeState, offerChallenge, parseChatCommand, parseRedemption, skipHead,
  type ChallengeInput, type ChallengeRules, type ChallengeState, type ChallengeVerdict
} from '@readyup/session'

/**
 * Twitch EventSub over WebSocket: chat messages and channel-point redemptions in, viewer challenges out.
 * Read-only (it never posts to chat). Connects only while the user is signed in AND has challenges switched on.
 * Hosts: eventsub.wss.twitch.tv (socket) and api.twitch.tv (creating the two subscriptions).
 */
export const EVENTSUB_URL = 'wss://eventsub.wss.twitch.tv/ws'
export const HELIX_URL = 'https://api.twitch.tv/helix'

/** A reconnect address has to be Twitch's own event server: LevelUp talks only to the hosts it names. */
export function isTwitchSocket(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'wss:' && u.hostname === 'eventsub.wss.twitch.tv'
  } catch {
    return false
  }
}

export interface SocketLike {
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
  close(): void
}

export type EventsStatus = 'off' | 'connecting' | 'live' | 'retrying'

export interface EventsDeps {
  clientId: string
  token: () => Promise<string | null>
  userId: () => string | null
  connect?: (url: string) => SocketLike
  http?: typeof fetch
  eventsubUrl?: string
  helixUrl?: string
  onChange: (state: ChallengeState, verdict: ChallengeVerdict | null) => void
  onEvent?: (type: string, data: Record<string, unknown>) => void
  now?: () => number
}

interface Envelope {
  metadata?: { message_type?: string; subscription_type?: string }
  payload?: {
    session?: { id?: string; reconnect_url?: string }
    event?: {
      chatter_user_login?: string; message?: { text?: string }
      user_login?: string; user_input?: string; reward?: { title?: string }
    }
  }
}

export class TwitchEvents {
  private socket: SocketLike | null = null
  private state: ChallengeState = emptyChallengeState()
  private status: EventsStatus = 'off'
  private retry: NodeJS.Timeout | null = null
  private wanted = false
  private rules: ChallengeRules | null = null

  constructor(private readonly d: EventsDeps) {}

  getStatus(): EventsStatus { return this.status }
  getState(): ChallengeState { return this.state }

  /** Called whenever settings or sign-in change. */
  sync(rules: ChallengeRules, signedIn: boolean): void {
    this.rules = rules
    const want = rules.enabled && signedIn && Boolean(this.d.clientId)
    if (want && !this.wanted) { this.wanted = true; this.open(this.d.eventsubUrl ?? EVENTSUB_URL) }
    if (!want && this.wanted) this.stop()
  }

  stop(): void {
    this.wanted = false
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    const s = this.socket
    this.socket = null
    s?.close()
    this.status = 'off'
  }

  completeHead(): void { this.state = completeHead(this.state); this.d.onChange(this.state, null) }
  skipHead(): void { this.state = skipHead(this.state); this.d.onChange(this.state, null) }
  /** New stream, fresh caps. */
  reset(): void { this.state = emptyChallengeState(); this.d.onChange(this.state, null) }

  private open(url: string): void {
    this.status = this.status === 'retrying' ? 'retrying' : 'connecting'
    const connect = this.d.connect ?? ((u: string) => new WebSocket(u) as unknown as SocketLike)
    let sock: SocketLike
    try { sock = connect(url) } catch { return this.scheduleRetry() }
    this.socket = sock
    sock.onmessage = (ev) => void this.onMessage(sock, ev.data)
    sock.onclose = () => { if (this.socket === sock) { this.socket = null; this.scheduleRetry() } }
    sock.onerror = () => sock.close()
  }

  private scheduleRetry(): void {
    if (!this.wanted || this.retry) return
    this.status = 'retrying'
    this.d.onChange(this.state, null)
    this.retry = setTimeout(() => { this.retry = null; if (this.wanted) this.open(this.d.eventsubUrl ?? EVENTSUB_URL) }, 15_000)
  }

  private async onMessage(sock: SocketLike, raw: unknown): Promise<void> {
    let msg: Envelope
    try { msg = JSON.parse(String(raw)) as Envelope } catch { return }
    const type = msg.metadata?.message_type
    if (type === 'session_welcome' && msg.payload?.session?.id) {
      const ok = await this.subscribe(msg.payload.session.id)
      if (!ok) { sock.close(); return }
      this.status = 'live'
      this.d.onEvent?.('twitch.events_live', {})
      this.d.onChange(this.state, null)
      return
    }
    if (type === 'session_reconnect' && msg.payload?.session?.reconnect_url) {
      if (!this.d.eventsubUrl && !isTwitchSocket(msg.payload.session.reconnect_url)) { sock.close(); return }
      // Twitch moves us to a new server; the old socket closes once the new one says welcome.
      const old = sock
      this.open(msg.payload.session.reconnect_url)
      setTimeout(() => old.close(), 1000)
      return
    }
    if (type === 'revocation') { this.d.onEvent?.('twitch.events_revoked', {}); this.stop(); return }
    if (type !== 'notification' || !this.rules) return
    const ev = msg.payload?.event
    const now = (this.d.now ?? Date.now)()
    let input: ChallengeInput | null = null
    if (msg.metadata?.subscription_type === 'channel.chat.message' && ev?.chatter_user_login && ev.message?.text) {
      const c = parseChatCommand(ev.message.text)
      if (c) input = { source: 'chat', viewer: ev.chatter_user_login, at: now, ...c }
    }
    if (msg.metadata?.subscription_type === 'channel.channel_points_custom_reward_redemption.add' && ev?.user_login && ev.reward?.title) {
      const c = parseRedemption(ev.reward.title, ev.user_input ?? '')
      if (c) input = { source: 'redemption', viewer: ev.user_login, at: now, ...c }
    }
    if (!input) return
    const { state, verdict } = offerChallenge(this.state, this.rules, input)
    this.state = state
    this.d.onEvent?.('twitch.challenge', { ok: verdict.ok, reason: verdict.ok ? null : verdict.reason, source: input.source })
    this.d.onChange(this.state, verdict)
  }

  private async subscribe(sessionId: string): Promise<boolean> {
    const token = await this.d.token()
    const uid = this.d.userId()
    if (!token || !uid) return false
    const http = this.d.http ?? fetch
    const sub = (type: string, condition: Record<string, string>): Promise<Response> => http(`${this.d.helixUrl ?? HELIX_URL}/eventsub/subscriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Client-Id': this.d.clientId, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, version: '1', condition, transport: { method: 'websocket', session_id: sessionId } })
    })
    try {
      const [chat, points] = await Promise.all([
        sub('channel.chat.message', { broadcaster_user_id: uid, user_id: uid }),
        sub('channel.channel_points_custom_reward_redemption.add', { broadcaster_user_id: uid })
      ])
      // Channel points need affiliate/partner; chat alone is enough to run.
      return chat.ok || points.ok
    } catch {
      return false
    }
  }
}
