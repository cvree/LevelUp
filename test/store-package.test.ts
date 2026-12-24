import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script without type declarations
import { storeIdentity, withIdentityFile } from '../scripts/store-package.mjs'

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
    if (!r.ok) expect(r.reason).toBe('Store package skipped: STORE_IDENTITY_NAME, STORE_PUBLISHER, STORE_PUBLISHER_NAME not set yet (Partner Center → Product identity → build/store-identity.json).')
    const one = check({ ...good, STORE_PUBLISHER: '' })
    if (!one.ok) expect(one.reason).toContain('skipped: STORE_PUBLISHER not set')
  })
  it('catches values pasted from the wrong field', () => {
    expect(check({ ...good, STORE_PUBLISHER: '1A2B3C4D-1111' }).ok).toBe(false)
    expect(check({ ...good, STORE_IDENTITY_NAME: 'Level Up!' }).ok).toBe(false)
  })
  it('reads the committed identity file, and the environment overrides it', () => {
    const merge = withIdentityFile as (env: Record<string, string | undefined>, file: unknown) => Record<string, string | undefined>
    const file = { identityName: '12345cv.LevelUp', publisher: 'CN=ABC', publisherName: 'cv' }
    expect(check(merge({}, file))).toEqual({ ok: true, identityName: '12345cv.LevelUp', publisher: 'CN=ABC', publisherName: 'cv' })
    expect(check(merge({ STORE_IDENTITY_NAME: 'LevelUp.CI' }, file))).toMatchObject({ identityName: 'LevelUp.CI', publisher: 'CN=ABC' })
    expect(check(merge({ STORE_PUBLISHER: '  ' }, { ...file, publisher: '' })).ok).toBe(false)
    expect(check(merge({}, null)).ok).toBe(false)
  })
})
