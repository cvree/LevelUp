import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DIR_NAME, LEGACY_DIR_NAME, MARKER, resolveUserData } from './migrate'

const root = (): string => mkdtempSync(join(tmpdir(), 'levelup-migrate-'))
const seedLegacy = (appData: string, files: Record<string, string>): string => {
  const legacy = join(appData, LEGACY_DIR_NAME)
  mkdirSync(legacy, { recursive: true })
  for (const [name, body] of Object.entries(files)) writeFileSync(join(legacy, name), body)
  return legacy
}

describe('moving Ready Up data to LevelUp', () => {
  it('a new user gets the LevelUp folder and nothing is copied', () => {
    const a = root()
    expect(resolveUserData(a)).toEqual({ kind: 'fresh', dir: join(a, DIR_NAME) })
  })

  it('copies every data file intact, marks it, and leaves the old folder untouched', () => {
    const a = root()
    const legacy = seedLegacy(a, {
      'settings.json': '{"version":2,"onboarded":true}',
      'history.json': '{"records":[1,2,3]}',
      'window-state.json': '{"width":1200}',
      'Cache': 'chromium cache, not ours'
    })
    const r = resolveUserData(a)
    expect(r).toEqual({ kind: 'migrated', dir: join(a, DIR_NAME), files: ['settings.json', 'history.json', 'window-state.json'] })
    for (const f of ['settings.json', 'history.json', 'window-state.json']) {
      expect(readFileSync(join(a, DIR_NAME, f), 'utf8')).toBe(readFileSync(join(legacy, f), 'utf8'))
    }
    expect(existsSync(join(a, DIR_NAME, MARKER))).toBe(true)
    expect(existsSync(join(a, DIR_NAME, 'Cache'))).toBe(false)
    expect(existsSync(join(a, DIR_NAME, '.migrating'))).toBe(false)
    expect(readdirSync(legacy).sort()).toEqual(['Cache', 'history.json', 'settings.json', 'window-state.json'])
  })

  it('runs only once: later launches keep the LevelUp data even if the old folder changes', () => {
    const a = root()
    const legacy = seedLegacy(a, { 'settings.json': '{"v":"old"}' })
    resolveUserData(a)
    writeFileSync(join(a, DIR_NAME, 'settings.json'), '{"v":"new"}')
    writeFileSync(join(legacy, 'settings.json'), '{"v":"changed later"}')
    expect(resolveUserData(a).kind).toBe('already')
    expect(readFileSync(join(a, DIR_NAME, 'settings.json'), 'utf8')).toBe('{"v":"new"}')
  })

  it('an existing LevelUp folder is never overwritten by old data', () => {
    const a = root()
    seedLegacy(a, { 'settings.json': '{"v":"old"}' })
    mkdirSync(join(a, DIR_NAME))
    writeFileSync(join(a, DIR_NAME, 'history.json'), '{"v":"levelup"}')
    expect(resolveUserData(a).kind).toBe('already')
    expect(existsSync(join(a, DIR_NAME, 'settings.json'))).toBe(false)
  })

  it('if the copy fails, keeps using the old folder', () => {
    const a = root()
    const legacy = seedLegacy(a, { 'settings.json': '{}' })
    writeFileSync(join(a, DIR_NAME), 'a file where the folder should be')
    const r = resolveUserData(a)
    expect(r.kind).toBe('failed')
    expect(r.dir).toBe(legacy)
    expect(readFileSync(join(legacy, 'settings.json'), 'utf8')).toBe('{}')
  })
})
