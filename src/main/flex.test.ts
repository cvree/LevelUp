import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FlexStore, decodeFlexJpeg, type KeyProtector } from './flex'

const xor = (b: Buffer): Buffer => Buffer.from(b.map((x) => x ^ 0x5a))
const protector: KeyProtector = { available: () => true, protect: xor, unprotect: xor }
const jpeg = (n = 500): Buffer => { const b = Buffer.alloc(n, 7); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b }
const dir = (): string => mkdtempSync(join(tmpdir(), 'readyup-flex-'))

describe('flex check store', () => {
  it('stores photos encrypted in its own folder and reads them back', () => {
    const d = dir()
    const s = new FlexStore(d, protector)
    const e = s.save(jpeg(), 1_765_000_000_000, false)
    expect(e.id).toBe('1765000000000')
    const files = readdirSync(join(d, 'flex-check')).sort()
    expect(files).toEqual(['1765000000000.lufx', 'key.bin'])
    const raw = readFileSync(join(d, 'flex-check', '1765000000000.lufx'))
    expect(raw.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(false)
    expect(raw.includes(jpeg().subarray(3, 40))).toBe(false)
    expect(new FlexStore(d, protector).read(e.id)?.equals(jpeg())).toBe(true)
  })

  it('lists newest first with late shots marked', () => {
    const s = new FlexStore(dir(), protector)
    s.save(jpeg(), 1_765_000_000_000, false)
    s.save(jpeg(), 1_765_100_000_000, true)
    expect(s.list().map((e) => [e.id, e.late])).toEqual([['1765100000000-late', true], ['1765000000000', false]])
  })

  it('remembers which shot was asked for, and reads older photos without one', () => {
    const s = new FlexStore(dir(), protector)
    s.save(jpeg(), 1_765_000_000_000, false)
    const e = s.save(jpeg(), 1_765_100_000_000, true, 'bicep')
    expect(e.id).toBe('1765100000000-late-bicep')
    expect(s.list().map((x) => [x.shot, x.late])).toEqual([['bicep', true], [null, false]])
    expect(s.read(e.id)?.equals(jpeg())).toBe(true)
  })

  it('refuses ids that could escape the folder, and deletes one or all', () => {
    const d = dir()
    const s = new FlexStore(d, protector)
    const e = s.save(jpeg(), 1_765_000_000_000, false)
    expect(s.read('../settings')).toBeNull()
    expect(s.remove('../../x')).toBe(false)
    expect(s.remove(e.id)).toBe(true)
    expect(s.list()).toEqual([])
    s.save(jpeg(), 1_765_000_000_001, false)
    s.removeAll()
    expect(existsSync(join(d, 'flex-check'))).toBe(false)
  })

  it('fails closed when the OS cannot protect the key, and when a file is tampered with', () => {
    const off = new FlexStore(dir(), { ...protector, available: () => false })
    expect(() => off.save(jpeg(), 1, false)).toThrow(/Encryption/)
    const wrong = new FlexStore(dir(), protector)
    const e = wrong.save(jpeg(), 1_765_000_000_000, false)
    const other = new FlexStore(wrong.dir.replace(/flex-check$/, ''), { ...protector, unprotect: (b) => Buffer.from(b.map((x) => x ^ 0x11)) })
    expect(() => other.read(e.id)).toThrow()
  })

  it('accepts only real JPEG data URLs', () => {
    expect(decodeFlexJpeg(`data:image/jpeg;base64,${jpeg().toString('base64')}`)?.length).toBe(500)
    expect(decodeFlexJpeg(`data:image/png;base64,${jpeg().toString('base64')}`)).toBeNull()
    expect(decodeFlexJpeg(`data:image/jpeg;base64,${Buffer.alloc(500).toString('base64')}`)).toBeNull()
    expect(decodeFlexJpeg(42)).toBeNull()
  })
})
