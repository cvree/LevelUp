import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_CLIP_BYTES } from '../shared/sounds'
import { SoundPackStore, isAudio } from './sound-pack'

const dir = (): string => mkdtempSync(join(tmpdir(), 'levelup-sounds-'))
const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(64)])
const put = (d: string, name: string, data: Buffer | string): string => { writeFileSync(join(d, name), data); return join(d, name) }
const packFile = (clips: object): string => JSON.stringify({ version: 1, name: 'Loud', clips })

describe('your own sounds', () => {
  it('knows audio by its content', () => {
    expect(isAudio(wav)).toBe(true)
    expect(isAudio(Buffer.from('ID3\x04'))).toBe(true)
    expect(isAudio(Buffer.from([0xff, 0xfb, 0x90, 0]))).toBe(true)
    expect(isAudio(Buffer.from('MZ\x90\0'))).toBe(false)
    expect(isAudio(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(false) // a JPEG
  })
  it('keeps a copy across restarts, and puts one or all back', () => {
    const d = dir()
    const s = new SoundPackStore(d)
    expect(s.addClip('rep', put(d, 'My hit.wav', wav)).ok).toBe(true)
    expect(s.addClip('done', put(d, 'win.wav', wav)).ok).toBe(true)
    expect(new SoundPackStore(d).get().clips.rep?.[0]?.name).toBe('My hit')
    expect(Object.keys(s.clear('rep').clips)).toEqual(['done'])
    expect(s.clear('done').clips).toEqual({})
    expect(existsSync(join(d, 'sound-pack.json'))).toBe(false)
  })
  it('takes up to four sounds for one moment, and can take back the newest', () => {
    const d = dir()
    const s = new SoundPackStore(d)
    for (const n of ['a', 'b', 'c', 'd']) expect(s.addClip('rep', put(d, `${n}.wav`, wav)).ok).toBe(true)
    expect(s.addClip('rep', put(d, 'e.wav', wav)).ok).toBe(false)
    expect(s.clear('rep', true).clips.rep?.map((c) => c.name)).toEqual(['a', 'b', 'c'])
    expect(s.clear('rep').clips).toEqual({})
  })
  it('refuses files that are not sounds, too big or missing, and keeps what it had', () => {
    const d = dir()
    const s = new SoundPackStore(d)
    s.addClip('rep', put(d, 'a.wav', wav))
    expect(s.addClip('rep', put(d, 'b.wav', 'MZ not a sound')).ok).toBe(false)
    expect(s.addClip('rep', put(d, 'c.wav', Buffer.concat([wav, Buffer.alloc(MAX_CLIP_BYTES)]))).ok).toBe(false)
    expect(s.addClip('rep', join(d, 'gone.wav')).ok).toBe(false)
    expect(s.get().clips.rep?.map((c) => c.name)).toEqual(['a'])
  })
  it('loads a pack whole or not at all', () => {
    const d = dir()
    const s = new SoundPackStore(d)
    const clip = { name: 'Hit', data: wav.toString('base64') }
    expect(s.load(put(d, 'ok.levelup-sounds', packFile({ rep: [clip, clip] })))).toMatchObject({ ok: true, pack: { name: 'Loud' } })
    for (const bad of ['nope', packFile({}), packFile({ rep: clip }), packFile({ rep: [] }), packFile({ rep: Array(5).fill(clip) }), packFile({ rep: [clip], boom: [clip] }), packFile({ rep: [clip, { name: 'x', data: Buffer.from('MZ not a sound at all').toString('base64') }] })]) {
      expect(s.load(put(d, 'bad.levelup-sounds', bad)).ok).toBe(false)
    }
    expect(new SoundPackStore(d).get().clips.rep?.[0]?.name).toBe('Hit')
  })
})
