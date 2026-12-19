import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script without type declarations
import { nextVersion } from '../scripts/release-version.mjs'

const next = nextVersion as (pkg: string, tags: string[], bump: 'patch' | 'minor' | 'major') => string

describe('one-click release version', () => {
  it('ships package.json as is the first time', () => {
    expect(next('0.3.0', [], 'patch')).toBe('0.3.0')
    expect(next('0.3.0', ['v0.2.9'], 'minor')).toBe('0.3.0')
  })
  it('bumps the newest release after that', () => {
    expect(next('0.3.0', ['v0.3.0'], 'patch')).toBe('0.3.1')
    expect(next('0.3.0', ['v0.3.0', 'v0.3.4', 'v0.3.10'], 'patch')).toBe('0.3.11')
    expect(next('0.3.0', ['v0.3.2'], 'minor')).toBe('0.4.0')
    expect(next('0.3.0', ['v0.3.2'], 'major')).toBe('1.0.0')
  })
  it('ignores tags that are not plain versions', () => {
    expect(next('0.3.0', ['v0.3.0', 'v0.4.0-beta.1', 'nightly'], 'patch')).toBe('0.3.1')
  })
  it('refuses a package.json version it cannot bump', () => {
    expect(() => next('0.3', [], 'patch')).toThrow()
  })
})
