/**
 * Share cards arrive from the renderer as PNG data URLs. Main checks them strictly before saving to a file the
 * user picked or putting them on the clipboard: PNG only, bounded size, real PNG signature. Nothing is sent
 * anywhere and nothing is kept in app data.
 */
export const MAX_CARD_BYTES = 4 * 1024 * 1024
const PREFIX = 'data:image/png;base64,'
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export function decodeCardPng(raw: unknown): Buffer | null {
  if (typeof raw !== 'string' || !raw.startsWith(PREFIX)) return null
  const b64 = raw.slice(PREFIX.length)
  if (b64.length > Math.ceil((MAX_CARD_BYTES * 4) / 3) + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null
  const buf = Buffer.from(b64, 'base64')
  if (buf.length < 64 || buf.length > MAX_CARD_BYTES) return null
  if (!PNG_SIGNATURE.every((b, i) => buf[i] === b)) return null
  return buf
}

const KINDS = new Set(['level_up', 'streak', 'quota', 'session', 'profile'])

export function cardFileName(kind: unknown, now: Date): string {
  const k = typeof kind === 'string' && KINDS.has(kind) ? kind.replace('_', '-') : 'card'
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return `levelup-${k}-${stamp}.png`
}
