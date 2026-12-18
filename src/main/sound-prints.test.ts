import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { syntheticSound } from '@readyup/sim'
import { SoundPrintStore } from './sound-prints'

const dir = (): string => mkdtempSync(join(tmpdir(), 'prints-'))

describe('SoundPrintStore', () => {
  it('learns per game, keeps it across restarts, and clears', () => {
    const d = dir()
    const s = new SoundPrintStore(d)
    s.learn('overwatch2', syntheticSound('victory', 20, 1))
    expect(s.learn('overwatch2', syntheticSound('victory', 20, 2))[0]!.count).toBe(2)
    expect(s.get('marvel_rivals')).toEqual([])
    expect(new SoundPrintStore(d).get('overwatch2')[0]!.count).toBe(2)
    s.clear()
    expect(existsSync(join(d, 'sound-prints.json'))).toBe(false)
    expect(new SoundPrintStore(d).get('overwatch2')).toEqual([])
  })
  it('refuses anything that is not 2 s of band loudness, and shrugs off a broken file', () => {
    const d = dir()
    const s = new SoundPrintStore(d)
    expect(() => s.learn('overwatch2', [[1, 2, 3]])).toThrow()
    expect(() => s.learn('overwatch2', new Array(20).fill(new Array(24).fill(1e9)))).toThrow()
    writeFileSync(join(d, 'sound-prints.json'), '{nope')
    expect(new SoundPrintStore(d).get('overwatch2')).toEqual([])
  })
})
