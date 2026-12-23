import { mkdtempSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WidgetState } from '../shared/ipc'
import { DiscordPresence, activityFor } from './discord'

const BASE: WidgetState = {
  phase: 'move', focusRemainingMs: 0, focusTotalMs: 0, count: 4, target: 10, unit: 'push-ups', exercise: 'Push-ups',
  level: 6, xpIntoLevel: 0, xpForNextLevel: 100, streak: 5, quotaReps: 14, quota: 30, fighter: { legs: 0, arms: 0, chest: 0, core: 0 }, challenge: null, gymRank: null, owed: null, lastSet: null, clean: 0
}

describe('what friends see', () => {
  it('shows the set in progress with level, streak and quota', () => {
    expect(activityFor(BASE, 0)).toMatchObject({ details: 'Push-ups 4/10', state: 'LV 6 · 5-day streak · 14/30 reps today' })
    expect(activityFor({ ...BASE, gymRank: { name: 'Gold 2', step: 13, sr: 1320 } }, 0).state).toBe('Gym Gold 2 · LV 6 · 5-day streak · 14/30 reps today')
  })
  it('counts focus down with an end time', () => {
    const a = activityFor({ ...BASE, phase: 'focus', focusRemainingMs: 18 * 60_000 }, 1_000_000)
    expect(a.details).toBe('Focusing')
    expect(a.timestamps?.end).toBe(1_000_000 + 18 * 60_000)
  })
  it('leaves out a zero streak', () => {
    expect(activityFor({ ...BASE, phase: 'idle', streak: 0 }, 0).state).toBe('LV 6 · 14/30 reps today')
  })
})

// A stand-in for the Discord app's local IPC pipe.
function fakeDiscord(): { path: string; server: Server; frames: Array<{ op: number; body: Record<string, unknown> }> } {
  const path = join(mkdtempSync(join(tmpdir(), 'lu-discord-')), 'discord-ipc-0')
  const frames: Array<{ op: number; body: Record<string, unknown> }> = []
  const server = createServer((sock: Socket) => {
    let buf = Buffer.alloc(0)
    sock.on('data', (c: Buffer) => {
      buf = Buffer.concat([buf, c])
      while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
        const op = buf.readInt32LE(0)
        const len = buf.readInt32LE(4)
        const body = JSON.parse(buf.subarray(8, 8 + len).toString()) as Record<string, unknown>
        buf = buf.subarray(8 + len)
        frames.push({ op, body })
        if (op === 0) {
          const ready = Buffer.from(JSON.stringify({ cmd: 'DISPATCH', evt: 'READY', data: {} }))
          const head = Buffer.alloc(8)
          head.writeInt32LE(1, 0)
          head.writeInt32LE(ready.length, 4)
          sock.write(Buffer.concat([head, ready]))
        }
      }
    })
  })
  server.listen(path)
  return { path, server, frames }
}

let cleanup: Array<() => void> = []
afterEach(() => { cleanup.forEach((f) => f()); cleanup = [] })
const until = async (fn: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 10))
}

describe.skipIf(process.platform === 'win32')('Discord IPC', () => {
  it('handshakes with the client id, then sets the activity once per change', async () => {
    const d = fakeDiscord()
    const p = new DiscordPresence('123', () => [d.path])
    cleanup.push(() => { p.disconnect(); d.server.close() })
    p.setEnabled(true)
    await until(() => p.getStatus() === 'connected')
    expect(d.frames[0]).toEqual({ op: 0, body: { v: 1, client_id: '123' } })
    p.update(activityFor(BASE, 0))
    p.update(activityFor(BASE, 0))
    p.update(activityFor({ ...BASE, count: 5 }, 0))
    await until(() => d.frames.length >= 3)
    await new Promise((r) => setTimeout(r, 30))
    const sets = d.frames.filter((f) => f.op === 1)
    expect(sets).toHaveLength(2)
    expect((sets[1]!.body.args as { activity: { details: string } }).activity.details).toBe('Push-ups 5/10')
  })

  it('sends nothing while off, and says so when not configured or Discord is closed', async () => {
    const d = fakeDiscord()
    const off = new DiscordPresence('123', () => [d.path])
    off.update(activityFor(BASE, 0))
    await new Promise((r) => setTimeout(r, 30))
    expect(d.frames).toHaveLength(0)
    expect(off.getStatus()).toBe('off')
    const unconfigured = new DiscordPresence('', () => [d.path])
    unconfigured.setEnabled(true)
    expect(unconfigured.getStatus()).toBe('not_configured')
    const closed = new DiscordPresence('123', () => [join(tmpdir(), 'no-such-discord-ipc')])
    closed.setEnabled(true)
    await until(() => closed.getStatus() === 'no_discord')
    expect(closed.getStatus()).toBe('no_discord')
    closed.disconnect()
    d.server.close()
  })
})
