/**
 * Weekly recap clips arrive from the renderer as raw bytes. Main checks them strictly before writing them to a file
 * the user picked: MP4 or WebM only (by their real file signature, not the name), bounded size. Nothing is sent
 * anywhere and nothing is kept in app data.
 */
export const MAX_CLIP_BYTES = 64 * 1024 * 1024
const MIN_CLIP_BYTES = 1024
const EBML = [0x1a, 0x45, 0xdf, 0xa3]

export function decodeRecapClip(raw: unknown): { buf: Buffer; ext: 'mp4' | 'webm' } | null {
  if (!(raw instanceof Uint8Array)) return null
  if (raw.byteLength < MIN_CLIP_BYTES || raw.byteLength > MAX_CLIP_BYTES) return null
  const buf = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
  // ISO base media (MP4): a box whose type is "ftyp" right at the start.
  if (buf.toString('latin1', 4, 8) === 'ftyp') return { buf, ext: 'mp4' }
  if (EBML.every((b, i) => buf[i] === b)) return { buf, ext: 'webm' }
  return null
}

export function clipFileName(week: unknown, ext: 'mp4' | 'webm', now: Date): string {
  const w = typeof week === 'number' && Number.isInteger(week) && week >= 1 && week <= 53 ? week : 0
  const stamp = now.toISOString().slice(0, 10)
  return `levelup-week-${w}-recap-${stamp}.${ext}`
}
