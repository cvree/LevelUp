import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFpsLimit } from '@readyup/session'
import { OverwatchLock, isOverwatch, type LockStatus } from './game-lock'

const INI = '[Render.13]\r\nFrameRateCap = "240"\r\nFullScreenRefresh = "144"\r\n'

function setup() {
  const d = mkdtempSync(join(tmpdir(), 'levelup-owlock-'))
  const file = join(d, 'Settings_v0.ini')
  writeFileSync(file, INI)
  let procs: string[] = []
  const changes: Array<{ s: LockStatus; closed: boolean }> = []
  const lock = new OverwatchLock({
    file, stateFile: join(d, 'overwatch-lock.json'), pollMs: 10,
    listProcesses: async () => procs,
    onChange: (s, closed) => changes.push({ s, closed })
  })
  const fps = (): number | null => readFpsLimit('overwatch', readFileSync(file, 'utf8'))
  return { d, file, lock, changes, fps, setProcs: (p: string[]) => { procs = p } }
}
const wait = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms))

afterEach(() => vi.useRealTimers())

describe('Overwatch FPS lock', () => {
  it('spots Overwatch by its Battle.net code or name', () => {
    expect(isOverwatch({ name: 'OW', target: 'battlenet://Pro' })).toBe(true)
    expect(isOverwatch({ name: 'Overwatch 2', target: 'C:\\x.lnk' })).toBe(true)
    expect(isOverwatch({ name: 'Valorant', target: 'C:\\Riot\\valorant.lnk' })).toBe(false)
  })

  it('caps the file while on, keeps every other line, and restores the player\'s limit when switched off', async () => {
    const t = setup()
    expect(await t.lock.sync(true, 20)).toEqual({ state: 'locked', fps: 20, running: false })
    expect(t.fps()).toBe(20)
    expect(readFileSync(t.file, 'utf8')).toContain('FullScreenRefresh = "144"\r\n')
    await t.lock.sync(true, 15)
    expect(t.fps()).toBe(15)
    expect(await t.lock.sync(false, 15)).toEqual({ state: 'off' })
    expect(readFileSync(t.file, 'utf8')).toBe(INI)
    expect(existsSync(join(t.d, 'overwatch-lock.json'))).toBe(false)
  })

  it('an earned launch runs at the player\'s limit, then re-locks when the game closes', async () => {
    const t = setup()
    await t.lock.sync(true, 20)
    expect(await t.lock.beforeLaunch(true)).toBe(false)
    expect(t.fps()).toBe(240)
    t.setProcs(['explorer.exe', 'overwatch.exe'])
    await wait()
    expect(t.lock.getStatus()).toEqual({ state: 'unlocked', running: true })
    // The player picks 300 in-game; Overwatch writes it on exit.
    writeFileSync(t.file, INI.replace('"240"', '"300"'))
    t.setProcs(['explorer.exe'])
    await wait()
    expect(t.fps()).toBe(20)
    expect(t.changes.at(-1)).toEqual({ s: { state: 'locked', fps: 20, running: false }, closed: true })
    await t.lock.sync(false, 20)
    expect(t.fps()).toBe(300) // their new choice is what comes back
    t.lock.stop()
  })

  it('a skipped set launches capped', async () => {
    const t = setup()
    await t.lock.sync(true, 20)
    expect(await t.lock.beforeLaunch(false)).toBe(true)
    expect(t.fps()).toBe(20)
    t.lock.stop()
  })

  it('never writes while Overwatch is open, and locks once it closes', async () => {
    const t = setup()
    t.setProcs(['overwatch.exe'])
    expect(await t.lock.sync(true, 20)).toMatchObject({ state: 'locked', running: true })
    expect(t.fps()).toBe(240)
    t.setProcs([])
    await wait()
    expect(t.fps()).toBe(20)
    t.lock.stop()
  })

  it('switched off while Overwatch runs capped: the limit comes back once the game has closed, and stays', async () => {
    const t = setup()
    await t.lock.sync(true, 20)
    await t.lock.beforeLaunch(false)
    t.setProcs(['overwatch.exe'])
    expect(await t.lock.sync(false, 20)).toEqual({ state: 'off' })
    // Overwatch writes what it has in memory (the cap) when it exits.
    writeFileSync(t.file, INI.replace('"240"', '"20"'))
    t.setProcs([])
    await wait()
    expect(readFileSync(t.file, 'utf8')).toBe(INI)
    expect(existsSync(join(t.d, 'overwatch-lock.json'))).toBe(false)
    expect(t.lock.getStatus()).toEqual({ state: 'off' })
  })

  it('switched off during an earned session: a limit picked in-game is kept', async () => {
    const t = setup()
    await t.lock.sync(true, 20)
    await t.lock.beforeLaunch(true)
    t.setProcs(['overwatch.exe'])
    await t.lock.sync(false, 20)
    writeFileSync(t.file, INI.replace('"240"', '"300"'))
    t.setProcs([])
    await wait()
    expect(t.fps()).toBe(300)
    expect(existsSync(join(t.d, 'overwatch-lock.json'))).toBe(false)
  })

  it('restoreNow (uninstalling) puts the limit back at once', async () => {
    const t = setup()
    await t.lock.sync(true, 20)
    t.lock.restoreNow()
    expect(readFileSync(t.file, 'utf8')).toBe(INI)
  })

  it('survives a restart: the original limit comes from the saved state, not the capped file', async () => {
    const t = setup()
    await t.lock.sync(true, 20)
    const again = new OverwatchLock({ file: t.file, stateFile: join(t.d, 'overwatch-lock.json'), listProcesses: async () => [], onChange: () => undefined })
    await again.sync(false, 20)
    expect(readFileSync(t.file, 'utf8')).toBe(INI)
  })

  it('says so when the settings file is missing or unexpected, and leaves it alone', async () => {
    const t = setup()
    const missing = new OverwatchLock({ file: join(t.d, 'nope.ini'), stateFile: join(t.d, 's.json'), listProcesses: async () => [], onChange: () => undefined })
    expect(await missing.sync(true, 20)).toEqual({ state: 'no_file' })
    writeFileSync(t.file, '[Render.13]\r\nSomething = "1"\r\n')
    expect((await t.lock.sync(true, 20)).state).toBe('error')
    expect(readFileSync(t.file, 'utf8')).toBe('[Render.13]\r\nSomething = "1"\r\n')
  })
})
