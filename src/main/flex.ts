import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { isFlexShotId, type FlexShotId } from '@readyup/session'
import { writeFileAtomic } from './storage'

/**
 * Flex check photos: encrypted at rest in their own folder, nowhere else. Each photo is AES-256-GCM encrypted
 * with a random key; that key is itself protected by the OS (Electron safeStorage, i.e. Windows DPAPI). Files use
 * a non-image extension and hold only ciphertext, so nothing on disk is viewable without LevelUp on this account.
 * Photos are never uploaded. The file name holds only the time, whether it was late, and which shot was asked for.
 */
export interface KeyProtector {
  available(): boolean
  protect(key: Buffer): Buffer
  unprotect(blob: Buffer): Buffer
}

export interface FlexEntry { id: string; takenAt: number; late: boolean; shot: FlexShotId | null; bytes: number }

export const FLEX_DIR = 'flex-check'
export const MAX_FLEX_BYTES = 3 * 1024 * 1024
const EXT = '.lufx'
const ID = /^(\d{13})(-late)?(?:-([a-z]{2,8}))?$/
const JPEG_PREFIX = 'data:image/jpeg;base64,'

/** Strict check for a JPEG data URL from the renderer. */
export function decodeFlexJpeg(raw: unknown): Buffer | null {
  if (typeof raw !== 'string' || !raw.startsWith(JPEG_PREFIX)) return null
  const b64 = raw.slice(JPEG_PREFIX.length)
  if (b64.length > Math.ceil((MAX_FLEX_BYTES * 4) / 3) + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null
  const buf = Buffer.from(b64, 'base64')
  if (buf.length < 128 || buf.length > MAX_FLEX_BYTES) return null
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null
  return buf
}

export class FlexStore {
  readonly dir: string
  private key: Buffer | null = null

  constructor(userData: string, private readonly protector: KeyProtector) {
    this.dir = join(userData, FLEX_DIR)
  }

  available(): boolean {
    return this.protector.available()
  }

  private getKey(): Buffer {
    if (this.key) return this.key
    const keyFile = join(this.dir, 'key.bin')
    if (existsSync(keyFile)) {
      this.key = this.protector.unprotect(readFileSync(keyFile))
    } else {
      mkdirSync(this.dir, { recursive: true })
      const key = randomBytes(32)
      writeFileAtomic(keyFile, this.protector.protect(key))
      this.key = key
    }
    if (this.key.length !== 32) throw new Error('Flex check key is damaged')
    return this.key
  }

  list(): FlexEntry[] {
    if (!existsSync(this.dir)) return []
    const out: FlexEntry[] = []
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith(EXT)) continue
      const id = f.slice(0, -EXT.length)
      const m = ID.exec(id)
      if (!m || (m[3] !== undefined && !isFlexShotId(m[3]))) continue
      const shot = m[3] !== undefined && isFlexShotId(m[3]) ? m[3] : null
      out.push({ id, takenAt: Number(m[1]), late: Boolean(m[2]), shot, bytes: statSync(join(this.dir, f)).size })
    }
    return out.sort((a, b) => b.takenAt - a.takenAt)
  }

  save(jpeg: Buffer, takenAt: number, late: boolean, shot: FlexShotId | null = null): FlexEntry {
    if (!this.available()) throw new Error('Encryption is not available on this PC')
    const key = this.getKey()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const body = Buffer.concat([cipher.update(jpeg), cipher.final()])
    const blob = Buffer.concat([iv, cipher.getAuthTag(), body])
    const id = `${Math.round(takenAt)}${late ? '-late' : ''}${shot ? `-${shot}` : ''}`
    writeFileAtomic(join(this.dir, `${id}${EXT}`), blob)
    return { id, takenAt: Math.round(takenAt), late, shot, bytes: blob.length }
  }

  read(id: string): Buffer | null {
    if (!ID.test(id)) return null
    const file = join(this.dir, `${id}${EXT}`)
    if (!existsSync(file)) return null
    const blob = readFileSync(file)
    const decipher = createDecipheriv('aes-256-gcm', this.getKey(), blob.subarray(0, 12))
    decipher.setAuthTag(blob.subarray(12, 28))
    return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()])
  }

  remove(id: string): boolean {
    if (!ID.test(id)) return false
    const file = join(this.dir, `${id}${EXT}`)
    if (!existsSync(file)) return false
    unlinkSync(file)
    return true
  }

  /** Deletes every photo and the key. */
  removeAll(): void {
    rmSync(this.dir, { recursive: true, force: true })
    this.key = null
  }
}
