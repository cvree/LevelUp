import { describe, expect, it } from 'vitest'
import { MAX_CLIP_BYTES, clipFileName, decodeRecapClip } from './recap'

const mp4 = (): Uint8Array => {
  const b = new Uint8Array(4096)
  b.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])
  return b
}
const webm = (): Uint8Array => {
  const b = new Uint8Array(4096)
  b.set([0x1a, 0x45, 0xdf, 0xa3])
  return b
}

describe('recap clip files', () => {
  it('accepts real MP4 and WebM by their signature', () => {
    expect(decodeRecapClip(mp4())?.ext).toBe('mp4')
    expect(decodeRecapClip(webm())?.ext).toBe('webm')
  })

  it('refuses anything else, tiny files, huge files and non-bytes', () => {
    const png = new Uint8Array(4096)
    png.set([0x89, 0x50, 0x4e, 0x47])
    expect(decodeRecapClip(png)).toBeNull()
    expect(decodeRecapClip(mp4().subarray(0, 100))).toBeNull()
    expect(decodeRecapClip('data:video/mp4;base64,AAAA')).toBeNull()
    expect(decodeRecapClip([0x1a, 0x45, 0xdf, 0xa3])).toBeNull()
    const big = { byteLength: MAX_CLIP_BYTES + 1 }
    expect(decodeRecapClip(big)).toBeNull()
  })

  it('names the file after the week, and never trusts the week it is given', () => {
    const now = new Date('2026-12-18T12:00:00Z')
    expect(clipFileName(51, 'mp4', now)).toBe('levelup-week-51-recap-2026-12-18.mp4')
    expect(clipFileName('../../x', 'webm', now)).toBe('levelup-week-0-recap-2026-12-18.webm')
    expect(clipFileName(99, 'mp4', now)).toBe('levelup-week-0-recap-2026-12-18.mp4')
  })
})
