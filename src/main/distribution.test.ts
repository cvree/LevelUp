import { describe, expect, it } from 'vitest'
import { detectDistribution } from './distribution'

describe('detectDistribution', () => {
  it('is the Store package when Windows says the app runs packaged', () => {
    expect(detectDistribution({ platform: 'win32', packaged: true, windowsStore: true })).toBe('store')
  })
  it('is the GitHub installer for a packaged Windows build outside the Store', () => {
    expect(detectDistribution({ platform: 'win32', packaged: true, windowsStore: undefined })).toBe('installer')
    expect(detectDistribution({ platform: 'win32', packaged: true, windowsStore: false })).toBe('installer')
  })
  it('is source in development and off Windows, even if a flag is set', () => {
    expect(detectDistribution({ platform: 'win32', packaged: false, windowsStore: true })).toBe('source')
    expect(detectDistribution({ platform: 'linux', packaged: true, windowsStore: true })).toBe('source')
  })
  it('lets end-to-end tests pretend', () => {
    expect(detectDistribution({ platform: 'linux', packaged: false, windowsStore: undefined, e2e: 'store' })).toBe('store')
  })
})
