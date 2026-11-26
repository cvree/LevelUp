import { describe, expect, it } from 'vitest'
import { GAME_PRESETS } from '../shared/game-presets'
import { GameSchema } from '../shared/ipc'
import { checkUrlTarget } from './launcher-rules'

describe('game presets', () => {
  it('are all links Ready Up agrees to open', () => {
    for (const p of GAME_PRESETS) {
      expect(checkUrlTarget(p.target), p.key).toMatchObject({ ok: true, label: p.via })
      expect(GameSchema.safeParse({ id: p.key, name: p.name, kind: 'url', target: p.target }).success, p.key).toBe(true)
    }
  })

  it('have unique keys', () => {
    expect(new Set(GAME_PRESETS.map((p) => p.key)).size).toBe(GAME_PRESETS.length)
  })
})
