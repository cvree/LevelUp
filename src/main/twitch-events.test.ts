import { describe, expect, it } from 'vitest'
import { DEFAULT_CHALLENGE_RULES, type ChallengeState, type ChallengeVerdict } from '@readyup/session'
import { TwitchEvents, type SocketLike, isTwitchSocket } from './twitch-events'

class FakeSocket implements SocketLike {
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  constructor(readonly url: string) {}
  close(): void { this.closed = true; this.onclose?.() }
  send(v: object): void { this.onmessage?.({ data: JSON.stringify(v) }) }
}

const RULES = { ...DEFAULT_CHALLENGE_RULES, enabled: true, globalCooldownMs: 0 }
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 10))

function setup(httpOk = true) {
  const sockets: FakeSocket[] = []
  const posts: Array<{ url: string; body: { type: string; condition: Record<string, string>; transport: { session_id: string } }; auth: string }> = []
  const changes: Array<{ state: ChallengeState; verdict: ChallengeVerdict | null }> = []
  const ev = new TwitchEvents({
    clientId: 'cid', token: async () => 'tok', userId: () => '42',
    connect: (url) => { const s = new FakeSocket(url); sockets.push(s); return s },
    http: (async (url: string, init: RequestInit) => {
      posts.push({ url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).Authorization) })
      return new Response('{}', { status: httpOk ? 202 : 403 })
    }) as typeof fetch,
    onChange: (state, verdict) => changes.push({ state, verdict }),
    now: () => 1_765_000_000_000
  })
  return { ev, sockets, posts, changes }
}

const welcome = { metadata: { message_type: 'session_welcome' }, payload: { session: { id: 'sess1' } } }
const chat = (login: string, text: string) => ({ metadata: { message_type: 'notification', subscription_type: 'channel.chat.message' }, payload: { event: { chatter_user_login: login, message: { text } } } })

describe('Twitch EventSub challenges', () => {
  it('stays disconnected until signed in AND switched on', () => {
    const { ev, sockets } = setup()
    ev.sync(RULES, false)
    ev.sync({ ...RULES, enabled: false }, true)
    expect(sockets).toHaveLength(0)
    expect(ev.getStatus()).toBe('off')
  })

  it('subscribes to chat and redemptions on welcome, then queues !pushups', async () => {
    const { ev, sockets, posts, changes } = setup()
    ev.sync(RULES, true)
    sockets[0]!.send(welcome)
    await tick()
    expect(ev.getStatus()).toBe('live')
    expect(changes).toEqual([{ state: ev.getState(), verdict: null }]) // the app hears it's live
    changes.length = 0
    expect(posts.map((p) => p.body.type).sort()).toEqual(['channel.channel_points_custom_reward_redemption.add', 'channel.chat.message'])
    expect(posts.every((p) => p.body.transport.session_id === 'sess1' && p.auth === 'Bearer tok')).toBe(true)
    sockets[0]!.send(chat('FanOne', '!pushups 40'))
    sockets[0]!.send(chat('fan2', 'gg'))
    await tick()
    expect(changes).toHaveLength(1)
    expect(changes[0]!.verdict).toMatchObject({ ok: true, reps: 25, trimmed: true })
    expect(ev.getState().queue[0]).toMatchObject({ viewer: 'fanone', exerciseId: 'push_up', reps: 25 })
    ev.completeHead()
    expect(ev.getState().queue).toEqual([])
  })

  it('follows a reconnect and closes when switched off', async () => {
    const { ev, sockets } = setup()
    ev.sync(RULES, true)
    sockets[0]!.send({ metadata: { message_type: 'session_reconnect' }, payload: { session: { reconnect_url: 'wss://eventsub.wss.twitch.tv/ws?id=2' } } })
    expect(sockets[1]!.url).toBe('wss://eventsub.wss.twitch.tv/ws?id=2')
    ev.sync({ ...RULES, enabled: false }, true)
    expect(sockets[1]!.closed).toBe(true)
    expect(ev.getStatus()).toBe('off')
  })

  it('only moves to Twitch\'s own address, over an encrypted connection', () => {
    expect(isTwitchSocket('wss://eventsub.wss.twitch.tv/ws?id=2')).toBe(true)
    for (const url of ['wss://evil.example/ws', 'ws://eventsub.wss.twitch.tv/ws', 'wss://eventsub.wss.twitch.tv.evil.example/ws', 'nope']) expect(isTwitchSocket(url), url).toBe(false)
    const { ev, sockets } = setup()
    ev.sync(RULES, true)
    sockets[0]!.send({ metadata: { message_type: 'session_reconnect' }, payload: { session: { reconnect_url: 'wss://evil.example/ws' } } })
    expect(sockets).toHaveLength(1)
  })

  it('gives up on the socket if Twitch refuses the subscriptions', async () => {
    const { ev, sockets } = setup(false)
    ev.sync(RULES, true)
    sockets[0]!.send(welcome)
    await tick()
    expect(sockets[0]!.closed).toBe(true)
    expect(ev.getStatus()).toBe('retrying')
    ev.stop()
  })
})
