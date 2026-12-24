import { describe, expect, it } from 'vitest'
import { archOf, deviceOf, installer } from '../src/device'

const nav = (userAgent: string, maxTouchPoints = 0): { userAgent: string; maxTouchPoints: number } => ({ userAgent, maxTouchPoints })
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

describe('which device', () => {
  it('a Windows PC, with or without a touch screen', () => {
    expect(deviceOf(nav(WIN))).toBe('windows')
    expect(deviceOf(nav(WIN, 10))).toBe('windows')
  })
  it('phones, and iPads that say they are Macs', () => {
    expect(deviceOf(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Mobile/15E148', 5))).toBe('phone')
    expect(deviceOf(nav('Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/143.0.0.0 Mobile Safari/537.36', 5))).toBe('phone')
    expect(deviceOf(nav(MAC, 5))).toBe('phone')
  })
  it('Macs and Linux', () => {
    expect(deviceOf(nav(MAC))).toBe('other')
    expect(deviceOf(nav('Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0.0.0', 10))).toBe('other')
  })
})

describe('which installer', () => {
  const uach = (f: () => Promise<{ architecture?: string }>): Parameters<typeof archOf>[0] => ({ ...nav(WIN), userAgentData: { getHighEntropyValues: f } })
  it('ARM only when the browser says so', async () => {
    expect(await archOf(uach(async () => ({ architecture: 'arm' })))).toBe('arm64')
    expect(await archOf(uach(async () => ({ architecture: 'x86' })))).toBe('x64')
    expect(await archOf(uach(() => Promise.reject(new Error('no'))))).toBe('x64')
    expect(await archOf(nav(WIN))).toBe('x64')
  })
  it('names the files the release publishes', () => {
    expect(installer('arm64')).toMatch(/\/releases\/latest\/download\/LevelUp-Setup-arm64\.exe$/)
  })
})
