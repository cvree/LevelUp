import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateView } from '../shared/ipc'
import { UpdateRunner, friendlyUpdateError, isUpdateHost, type UpdateEngine, type UpdateEngineEvents, type UpdateRunnerDeps } from './updater'

function setup(opts: Partial<Omit<UpdateRunnerDeps, 'enabled' | 'idle'>> & { enabled?: boolean; idle?: boolean } = {}) {
  const { enabled: en, idle: id, ...over } = opts
  let enabled = en === undefined ? true : en
  let idle = id ?? false
  let ev: UpdateEngineEvents | null = null
  const engine = { check: vi.fn(), install: vi.fn(), setInstallOnQuit: vi.fn() } satisfies UpdateEngine
  const views: UpdateView[] = []
  const events: Array<{ type: string; data: Record<string, unknown> }> = []
  const beforeQuietInstall = vi.fn()
  const createEngine = vi.fn((e: UpdateEngineEvents) => { ev = e; return engine })
  const r = new UpdateRunner({
    current: '0.3.0',
    supported: true,
    enabled: () => enabled,
    idle: () => idle,
    beforeQuietInstall,
    createEngine,
    onView: (v) => views.push(v),
    onEvent: (type, data) => events.push({ type, data }),
    now: () => 1000,
    firstCheckMs: 10,
    everyMs: 1000,
    idlePollMs: 100,
    ...over
  })
  return {
    r, engine, views, events, beforeQuietInstall, createEngine,
    ev: () => { if (!ev) throw new Error('no engine'); return ev },
    setEnabled: (v: boolean) => { enabled = v },
    setIdle: (v: boolean) => { idle = v }
  }
}

describe('auto-update', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('does nothing at all while switched off', () => {
    const t = setup({ enabled: false })
    t.r.sync()
    vi.advanceTimersByTime(10_000)
    expect(t.createEngine).not.toHaveBeenCalled()
    expect(t.r.view().status.kind).toBe('off')
    expect(t.r.checkNow().status.kind).toBe('off')
  })

  it('is unsupported in development builds, whatever the setting', () => {
    const t = setup({ supported: false })
    t.r.sync()
    vi.advanceTimersByTime(10_000)
    expect(t.createEngine).not.toHaveBeenCalled()
    expect(t.r.view().status.kind).toBe('unsupported')
  })

  it('checks soon after start, then on a timer', () => {
    const t = setup()
    t.r.sync()
    expect(t.r.view().status.kind).toBe('idle')
    vi.advanceTimersByTime(10)
    expect(t.engine.check).toHaveBeenCalledTimes(1)
    t.ev().checking(); t.ev().none()
    vi.advanceTimersByTime(1000)
    expect(t.engine.check).toHaveBeenCalledTimes(2)
    expect(t.r.view().checkedAt).toBe(1000)
  })

  it('downloads, then waits for a quiet moment to install', () => {
    const t = setup()
    t.r.sync()
    t.ev().checking()
    t.ev().available('0.4.0')
    t.ev().progress(41.6)
    expect(t.r.view().status).toEqual({ kind: 'downloading', version: '0.4.0', percent: 42 })
    t.ev().downloaded('0.4.0')
    expect(t.r.view().status).toEqual({ kind: 'ready', version: '0.4.0' })
    // Busy (window open, ready check, game or alarm): no install, and no new check either.
    vi.advanceTimersByTime(500)
    expect(t.engine.install).not.toHaveBeenCalled()
    t.r.checkNow()
    expect(t.engine.check).not.toHaveBeenCalled()
    t.setIdle(true)
    vi.advanceTimersByTime(100)
    expect(t.beforeQuietInstall).toHaveBeenCalledTimes(1)
    expect(t.engine.install).toHaveBeenCalledTimes(1)
    expect(t.events.map((e) => e.type)).toEqual(['update.available', 'update.downloaded', 'update.install'])
    vi.advanceTimersByTime(500)
    expect(t.engine.install).toHaveBeenCalledTimes(1)
  })

  it('installs straight away when it finishes downloading while LevelUp is in the tray', () => {
    const t = setup({ idle: true })
    t.r.sync()
    t.ev().available('0.4.0')
    t.ev().downloaded('0.4.0')
    expect(t.engine.install).toHaveBeenCalledTimes(1)
  })

  it('Restart now installs a downloaded update, and only that', () => {
    const t = setup()
    t.r.sync()
    expect(t.r.restartNow()).toBe(false)
    t.ev().available('0.4.0')
    t.ev().downloaded('0.4.0')
    expect(t.r.restartNow()).toBe(true)
    expect(t.beforeQuietInstall).not.toHaveBeenCalled()
    expect(t.engine.install).toHaveBeenCalledTimes(1)
    expect(t.r.restartNow()).toBe(false)
  })

  it('switching off stops the timers and cancels install-on-quit', () => {
    const t = setup()
    t.r.sync()
    expect(t.engine.setInstallOnQuit).toHaveBeenLastCalledWith(true)
    t.setEnabled(false)
    t.r.sync()
    expect(t.engine.setInstallOnQuit).toHaveBeenLastCalledWith(false)
    expect(t.r.view().status.kind).toBe('off')
    vi.advanceTimersByTime(10_000)
    expect(t.engine.check).not.toHaveBeenCalled()
  })

  it('a check already under way when updates are switched off can\'t turn Settings back to "up to date"', () => {
    const t = setup()
    t.r.sync()
    vi.advanceTimersByTime(10)
    t.ev().checking()
    t.setEnabled(false)
    t.r.sync()
    t.ev().none()
    expect(t.r.view().status.kind).toBe('off')
  })

  it('a failed check says what happened in plain words; no releases yet counts as up to date', () => {
    const t = setup()
    t.r.sync()
    t.ev().error('net::ERR_INTERNET_DISCONNECTED')
    expect(t.r.view().status).toEqual({ kind: 'error', message: "Couldn't reach GitHub. LevelUp tries again later." })
    t.ev().error('ERR_UPDATER_NO_PUBLISHED_VERSIONS No published versions on GitHub')
    expect(t.r.view().status.kind).toBe('idle')
    expect(friendlyUpdateError('sha512 checksum mismatch')).toMatch(/didn't check out/)
  })

  it('talks only to GitHub over https', () => {
    expect(isUpdateHost('https://github.com/cvree/LevelUp/releases.atom')).toBe(true)
    expect(isUpdateHost('https://release-assets.githubusercontent.com/x')).toBe(true)
    expect(isUpdateHost('https://objects.githubusercontent.com/x')).toBe(true)
    expect(isUpdateHost('http://github.com/x')).toBe(false)
    expect(isUpdateHost('https://github.com.evil.example/x')).toBe(false)
    expect(isUpdateHost('https://api.github.com/x')).toBe(false)
    expect(isUpdateHost('https://github.com:8443/x')).toBe(false)
    expect(isUpdateHost('not a url')).toBe(false)
  })

  it('leaves updates to the Microsoft Store: never creates an engine, never checks, says who updates it', () => {
    const t = setup({ storeManaged: true })
    t.r.sync()
    vi.advanceTimersByTime(10_000)
    expect(t.createEngine).not.toHaveBeenCalled()
    expect(t.r.checkNow().status).toEqual({ kind: 'store' })
    expect(t.r.restartNow()).toBe(false)
    expect(t.r.view().status).toEqual({ kind: 'store' })
    expect(t.views).toEqual([])
  })
})
