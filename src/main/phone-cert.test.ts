import { createPublicKey, X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadOrMakeCert, makeCert } from './phone-cert'

let dir = ''
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })

describe('phone camera certificate', () => {
  it('is a valid self-signed certificate for the home-network addresses, under Apple’s 825-day limit', () => {
    const now = new Date('2026-12-20T09:00:00Z')
    const { cert, key } = makeCert(['192.168.1.20', '127.0.0.1'], now)
    const x = new X509Certificate(cert)
    expect(x.subject).toBe('CN=LevelUp on this PC')
    expect(x.subjectAltName).toBe('IP Address:192.168.1.20, IP Address:127.0.0.1, DNS:localhost')
    expect(x.verify(createPublicKey(key))).toBe(true)
    expect(x.checkIP('192.168.1.20')).toBe('192.168.1.20')
    const days = (new Date(x.validTo).getTime() - now.getTime()) / 86_400_000
    expect(days).toBeGreaterThan(390)
    expect(days).toBeLessThan(400)
    expect(x.ca).toBe(false)
  })

  it('is made once and kept, so the phone only warns once', () => {
    dir = mkdtempSync(join(tmpdir(), 'lu-cert-'))
    const file = join(dir, 'phone-cert.json')
    const a = loadOrMakeCert(file, ['192.168.1.20'])
    const b = loadOrMakeCert(file, ['192.168.1.20', '10.0.0.5'])
    expect(b.cert).toBe(a.cert)
    expect(JSON.parse(readFileSync(file, 'utf8')).ips).toEqual(['192.168.1.20', '127.0.0.1'])
  })

  it('is made again when the PC’s address changes, it nearly expires, or the file is damaged', () => {
    dir = mkdtempSync(join(tmpdir(), 'lu-cert-'))
    const file = join(dir, 'phone-cert.json')
    const a = loadOrMakeCert(file, ['192.168.1.20'])
    const moved = loadOrMakeCert(file, ['192.168.1.33'])
    expect(moved.cert).not.toBe(a.cert)
    expect(new X509Certificate(moved.cert).checkIP('192.168.1.33')).toBe('192.168.1.33')
    const later = loadOrMakeCert(file, ['192.168.1.33'], new Date(Date.now() + 380 * 86_400_000))
    expect(later.cert).not.toBe(moved.cert)
    writeFileSync(file, '{"version":1,"cert":"nope","key":"nope","ips":["192.168.1.33"]}')
    expect(new X509Certificate(loadOrMakeCert(file, ['192.168.1.33']).cert).subject).toBe('CN=LevelUp on this PC')
  })
})
