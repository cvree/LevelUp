import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script without type declarations
import { storeIdentity } from '../scripts/store-package.mjs'

type Result = { ok: true; identityName: string; publisher: string; publisherName: string } | { ok: false; reason: string }
const check = storeIdentity as (env: Record<string, string | undefined>) => Result

const good = { STORE_IDENTITY_NAME: '12345cv.LevelUp', STORE_PUBLISHER: 'CN=1A2B3C4D-1111-2222-3333-444455556666', STORE_PUBLISHER_NAME: 'cv' }

describe('Store package identity', () => {
  it('uses Partner Center values as given, trimmed', () => {
    expect(check({ ...good, STORE_PUBLISHER_NAME: '  cv ' })).toEqual({ ok: true, identityName: '12345cv.LevelUp', publisher: good.STORE_PUBLISHER, publisherName: 'cv' })
  })
  it('skips cleanly and names exactly what is missing', () => {
    const r = check({})
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('Store package skipped: add STORE_IDENTITY_NAME, STORE_PUBLISHER, STORE_PUBLISHER_NAME (Partner Center → Product identity) as repository variables.')
    const one = check({ ...good, STORE_PUBLISHER: '' })
    if (!one.ok) expect(one.reason).toContain('add STORE_PUBLISHER (')
  })
  it('catches values pasted from the wrong field', () => {
    expect(check({ ...good, STORE_PUBLISHER: '1A2B3C4D-1111' }).ok).toBe(false)
    expect(check({ ...good, STORE_IDENTITY_NAME: 'Level Up!' }).ok).toBe(false)
  })
})
