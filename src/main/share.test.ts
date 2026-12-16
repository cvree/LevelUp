import { describe, expect, it } from 'vitest'
import { MAX_CARD_BYTES, cardFileName, decodeCardPng } from './share'

const png = (extra = 100): string => {
  const buf = Buffer.alloc(8 + extra)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf)
  return `data:image/png;base64,${buf.toString('base64')}`
}

describe('share card PNG checks', () => {
  it('accept a real PNG data URL', () => {
    expect(decodeCardPng(png())?.length).toBe(108)
  })

  it('refuse anything that is not a PNG data URL', () => {
    expect(decodeCardPng(42)).toBeNull()
    expect(decodeCardPng('data:image/jpeg;base64,AAAA')).toBeNull()
    expect(decodeCardPng('https://example.com/x.png')).toBeNull()
    expect(decodeCardPng(`data:image/png;base64,${Buffer.alloc(200).toString('base64')}`)).toBeNull()
    expect(decodeCardPng('data:image/png;base64,<script>')).toBeNull()
  })

  it('refuse oversized images', () => {
    expect(decodeCardPng(png(MAX_CARD_BYTES + 10))).toBeNull()
  })

  it('name files by moment, never by anything the renderer makes up', () => {
    const d = new Date('2026-12-16T09:30:00Z')
    expect(cardFileName('level_up', d)).toBe('levelup-level-up-2026-12-16-09-30-00.png')
    expect(cardFileName('../../evil', d)).toBe('levelup-card-2026-12-16-09-30-00.png')
  })
})
