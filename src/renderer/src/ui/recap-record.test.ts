import { describe, expect, it } from 'vitest'
import { extensionFor, formatLabel, pickRecapMime } from './recap-record'

describe('recap recording format', () => {
  it('prefers MP4 with H.264, then any MP4, then WebM', () => {
    expect(pickRecapMime(() => true)).toBe('video/mp4;codecs=avc1.640028,mp4a.40.2')
    expect(pickRecapMime((m) => m === 'video/mp4' || m.startsWith('video/webm'))).toBe('video/mp4')
    expect(pickRecapMime((m) => m === 'video/webm')).toBe('video/webm')
    expect(pickRecapMime(() => false)).toBeNull()
  })
  it('labels the file honestly from the codecs the recorder used', () => {
    expect(formatLabel('video/mp4;codecs=avc1.640028,mp4a.40.2')).toBe('MP4 (H.264)')
    expect(formatLabel('video/mp4;codecs=vp9,opus')).toBe('MP4 (VP9)')
    expect(formatLabel('video/webm;codecs=vp8,opus')).toBe('WEBM (VP8)')
    expect(formatLabel('video/webm')).toBe('WEBM')
    expect(extensionFor('video/mp4')).toBe('mp4')
  })
})
