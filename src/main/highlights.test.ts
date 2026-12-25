import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { HighlightClip } from '@readyup/session'
import type { KeyProtector } from './flex'
import { HighlightStore } from './highlights'

const xor = (b: Buffer): Buffer => Buffer.from(b.map((x) => x ^ 0x5a))
const protector: KeyProtector = { available: () => true, protect: xor, unprotect: xor }
const NOW = new Date(2026, 11, 23, 12).getTime()
const mp4 = (n = 4000): Uint8Array => { const b = Buffer.alloc(n, 7); b.write('ftypisom', 4, 'latin1'); return new Uint8Array(b) }
const clip = (at: number): HighlightClip => ({ id: String(at), at, sessionId: 's', exerciseId: 'push_up', reps: 10, result: null, flawless: true, hits: [1, 2], seconds: 3, focus: { x: 0.5, y: 0.5 } })
const dir = (): string => mkdtempSync(join(tmpdir(), 'levelup-hl-'))
const video = (key: string, soFar = false): Parameters<HighlightStore['finish']>[1] => ({ key, title: 'Week 52', range: 'r', caption: 'c', soFar })

describe('highlight store', () => {
  it('keeps clips as ciphertext only, and reads them back after a restart', () => {
    const d = dir()
    expect(new HighlightStore(d, protector).add(mp4(), clip(NOW), NOW)).toBe(true)
    expect(readFileSync(join(d, 'highlights', `${NOW}.luhc`)).includes(Buffer.from('ftyp'))).toBe(false)
    const again = new HighlightStore(d, protector)
    expect(again.view().clips).toEqual([clip(NOW)])
    expect(new Uint8Array(again.read(String(NOW))!)).toEqual(mp4())
    expect(again.read('../../settings')).toBeNull()
  })

  it('refuses anything that is not a video, and films nothing without encryption', () => {
    const d = dir()
    expect(new HighlightStore(d, protector).add(new Uint8Array(4000), clip(NOW), NOW)).toBe(false)
    expect(new HighlightStore(d, { ...protector, available: () => false }).add(mp4(), clip(NOW), NOW)).toBe(false)
    expect(existsSync(join(d, 'highlights'))).toBe(false)
  })

  it('a finished week keeps what the month needs; the month clears the rest; no video is ever overwritten', () => {
    const [d, out] = [dir(), dir()]
    const s = new HighlightStore(d, protector)
    for (let i = 0; i < 6; i++) s.add(mp4(), clip(NOW + i), NOW)
    s.finish(mp4(), video('week-2026-12-21', true), out, NOW)
    expect(s.view()).toMatchObject({ made: [], clips: { length: 6 } })
    const later = new Date(2027, 0, 2).getTime()
    s.finish(mp4(), video('week-2026-12-21'), out, later)
    expect(s.view().clips).toHaveLength(4)
    s.finish(mp4(), video('month-2026-12'), out, later + 1)
    s.finish(mp4(), video('month-2026-12'), out, later + 2)
    expect(s.view().clips).toEqual([])
    expect(readdirSync(join(d, 'highlights')).sort()).toEqual(['index.json', 'key.bin'])
    expect(readdirSync(out).sort()).toEqual(['levelup-month-2026-12-2.mp4', 'levelup-month-2026-12.mp4', 'levelup-week-2026-12-21-so-far.mp4', 'levelup-week-2026-12-21.mp4'])
    rmSync(join(out, 'levelup-month-2026-12.mp4'))
    expect(s.view().videos).toHaveLength(3)
  })

  it('drops the oldest past the size limit, and files the index does not know', () => {
    const d = dir()
    const s = new HighlightStore(d, protector, 9000)
    for (let i = 0; i < 3; i++) s.add(mp4(), clip(NOW + i), NOW)
    expect(s.view().clips.map((c) => c.at)).toEqual([NOW + 1, NOW + 2])
    writeFileSync(join(d, 'highlights', '123.luhc.9.tmp'), 'x')
    s.prune(NOW)
    expect(readdirSync(join(d, 'highlights')).filter((f) => f.includes('.luhc'))).toHaveLength(2)
  })

  it('deleting clips keeps the videos; deleting everything leaves only the video files', () => {
    const [d, out] = [dir(), dir()]
    const s = new HighlightStore(d, protector)
    s.add(mp4(), clip(NOW), NOW)
    s.finish(mp4(), video('week-2026-12-21', true), out, NOW)
    s.removeClips()
    expect(s.view()).toMatchObject({ clips: [], videos: { length: 1 } })
    s.removeAll()
    expect(existsSync(join(d, 'highlights'))).toBe(false)
    expect(readdirSync(out)).toHaveLength(1)
  })
})
