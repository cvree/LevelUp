import { generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import { readJson, writeFileAtomic } from './storage'

/**
 * The phone camera page needs HTTPS: phone browsers only let a page use the camera from a secure origin.
 * There is no website and no certificate authority here, so LevelUp makes its own self-signed certificate,
 * once, for this PC's home-network addresses. The phone shows a one-time "not private" warning for it.
 * Nothing about it ever leaves the PC except the certificate itself, which the phone sees when it connects.
 *
 * Built with node:crypto alone (ECDSA P-256, a minimal DER writer), so no extra dependency.
 */

const CertFileSchema = z.object({ version: z.literal(1), cert: z.string(), key: z.string(), ips: z.array(z.string()) })
export type PhoneCert = z.infer<typeof CertFileSchema>

/** Apple refuses server certificates valid for more than 825 days, and browsers prefer ≤ 398. */
const VALID_DAYS = 397

// --- Minimal DER ---
function len(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n])
  const bytes: number[] = []
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff)
  return Buffer.from([0x80 | bytes.length, ...bytes])
}
const tlv = (tag: number, body: Buffer): Buffer => Buffer.concat([Buffer.from([tag]), len(body.length), body])
const seq = (...items: Buffer[]): Buffer => tlv(0x30, Buffer.concat(items))
const set = (...items: Buffer[]): Buffer => tlv(0x31, Buffer.concat(items))
const octets = (b: Buffer): Buffer => tlv(0x04, b)
const bits = (b: Buffer): Buffer => tlv(0x03, Buffer.concat([Buffer.from([0]), b]))
const explicit = (n: number, b: Buffer): Buffer => tlv(0xa0 + n, b)
function integer(b: Buffer): Buffer {
  let i = 0
  while (i < b.length - 1 && b[i] === 0) i++
  const v = b.subarray(i)
  return tlv(0x02, (v[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), v]) : v)
}
function oid(dotted: string): Buffer {
  const [a = 0, b = 0, ...rest] = dotted.split('.').map(Number)
  const out = [a * 40 + b]
  for (const n of rest) {
    const chunk = [n & 0x7f]
    for (let v = n >> 7; v > 0; v >>= 7) chunk.unshift((v & 0x7f) | 0x80)
    out.push(...chunk)
  }
  return tlv(0x06, Buffer.from(out))
}
function utcTime(d: Date): Buffer {
  const p = (n: number): string => String(n).padStart(2, '0')
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  return tlv(0x17, Buffer.from(s, 'ascii'))
}
function ipBytes(ip: string): Buffer | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  return m ? Buffer.from(m.slice(1).map(Number)) : null
}

/** A self-signed server certificate for these IPv4 addresses (and localhost). Returns PEM cert and key. */
export function makeCert(ips: string[], now = new Date()): { cert: string; key: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const ecdsaSha256 = seq(oid('1.2.840.10045.4.3.2'))
  const name = seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from('LevelUp on this PC', 'utf8')))))
  const notBefore = new Date(now.getTime() - 24 * 3600_000)
  const notAfter = new Date(now.getTime() + VALID_DAYS * 24 * 3600_000)
  const san = [...ips.map(ipBytes).filter((b): b is Buffer => b !== null).map((b) => tlv(0x87, b)), tlv(0x82, Buffer.from('localhost', 'ascii'))]
  const extensions = seq(
    seq(oid('2.5.29.17'), octets(seq(...san))),
    seq(oid('2.5.29.19'), tlv(0x01, Buffer.from([0xff])), octets(seq())),
    seq(oid('2.5.29.15'), tlv(0x01, Buffer.from([0xff])), octets(tlv(0x03, Buffer.from([0x07, 0x80])))),
    seq(oid('2.5.29.37'), octets(seq(oid('1.3.6.1.5.5.7.3.1'))))
  )
  const serial = randomBytes(16)
  serial[0] = (serial[0] ?? 0) & 0x7f
  const tbs = seq(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    ecdsaSha256,
    name,
    seq(utcTime(notBefore), utcTime(notAfter)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    explicit(3, extensions)
  )
  const signature = sign('sha256', tbs, { key: privateKey as KeyObject, dsaEncoding: 'der' })
  const der = seq(tbs, ecdsaSha256, bits(signature))
  const b64 = der.toString('base64').replace(/(.{64})/g, '$1\n').trim()
  return { cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }
}

/**
 * The saved certificate, or a new one when there is none, it expires within a month, or this PC's main
 * home-network address isn't in it (a new address means one more warning on the phone, so it's kept otherwise).
 */
export function loadOrMakeCert(file: string, ips: string[], now = new Date()): PhoneCert {
  const saved = CertFileSchema.safeParse(readJson(file, () => {}))
  if (saved.success) {
    try {
      const x = new X509Certificate(saved.data.cert)
      const fresh = new Date(x.validTo).getTime() - now.getTime() > 30 * 24 * 3600_000
      if (fresh && (ips.length === 0 || saved.data.ips.includes(ips[0]!))) return saved.data
    } catch {
      // Unreadable: make a new one.
    }
  }
  const all = [...new Set([...ips, '127.0.0.1'])]
  const made = { version: 1 as const, ...makeCert(all, now), ips: all }
  writeFileAtomic(file, JSON.stringify(made, null, 2))
  return made
}
