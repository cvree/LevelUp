import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { HighlightClipSchema, clipsToKeep, type HighlightClip } from '@readyup/session'
import { NewHighlightVideoSchema, type HighlightVideo, type HighlightsView, type NewHighlightVideo } from '../shared/ipc'
import type { KeyProtector } from './flex'
import { decodeRecapClip } from './recap'
import { open, seal } from './seal'
import { writeFileAtomic } from './storage'

/**
 * Highlight clips: the last reps of each set, filmed only while the switch is on. Encrypted at rest like flex photos
 * (AES-256-GCM, key protected by Windows), and deleted once no video to come needs them. Finished videos are ordinary
 * files in the user's own Videos folder, because the point of them is to be watched and shared by the user.
 */
export const HIGHLIGHTS_DIR = 'highlights'
const EXT = '.luhc'
export const MAX_SET_CLIP_BYTES = 24 * 1024 * 1024
/** All waiting footage together. Past this the oldest goes first. */
export const MAX_FOOTAGE_BYTES = 1024 * 1024 * 1024
const MAX_VIDEOS = 200

const ClipEntrySchema = HighlightClipSchema.extend({ bytes: z.number().int().min(0) })
type ClipEntry = z.infer<typeof ClipEntrySchema>
const VideoEntrySchema = NewHighlightVideoSchema.extend({ id: z.string().max(80), madeAt: z.number(), path: z.string().max(4096) })
type VideoEntry = z.infer<typeof VideoEntrySchema>
const IndexSchema = z.object({
  version: z.literal(1),
  clips: z.array(ClipEntrySchema),
  made: z.array(z.string().max(40)),
  videos: z.array(VideoEntrySchema)
})
type Index = z.infer<typeof IndexSchema>
const EMPTY: Index = { version: 1, clips: [], made: [], videos: [] }

export class HighlightStore {
  readonly dir: string
  private index: Index
  private key: Buffer | null = null

  constructor(userData: string, private readonly protector: KeyProtector, private readonly maxFootage = MAX_FOOTAGE_BYTES) {
    this.dir = join(userData, HIGHLIGHTS_DIR)
    this.index = this.load()
  }

  view(): HighlightsView {
    return {
      available: this.protector.available(),
      clips: this.index.clips.map(({ bytes: _bytes, ...c }) => c),
      made: [...this.index.made],
      videos: this.index.videos.filter((v) => existsSync(v.path)).map(({ path, ...v }): HighlightVideo => ({ ...v, file: basename(path) })).sort((a, b) => b.madeAt - a.madeAt)
    }
  }

  add(raw: unknown, meta: unknown, now: number): boolean {
    const clip = HighlightClipSchema.safeParse(meta)
    const video = decodeRecapClip(raw)
    if (!clip.success || !video || video.buf.length > MAX_SET_CLIP_BYTES || !this.protector.available()) return false
    const c = clip.data
    if (this.index.clips.some((x) => x.id === c.id)) return false
    const blob = seal(this.getKey(), video.buf)
    writeFileAtomic(this.file(c.id), blob)
    this.save({ ...this.index, clips: [...this.index.clips, { ...c, bytes: blob.length }] })
    this.prune(now)
    return true
  }

  read(id: string): Buffer | null {
    if (!this.index.clips.some((c) => c.id === id) || !existsSync(this.file(id))) return null
    return open(this.getKey(), readFileSync(this.file(id)))
  }

  /** Writes a finished video into `folder` and drops the clips nothing needs any more. */
  finish(raw: unknown, meta: NewHighlightVideo, folder: string, now: number): HighlightVideo | null {
    const video = decodeRecapClip(raw)
    if (!video) return null
    mkdirSync(folder, { recursive: true })
    const base = `levelup-${meta.key}${meta.soFar ? '-so-far' : ''}`
    let path = join(folder, `${base}.${video.ext}`)
    for (let n = 2; existsSync(path); n++) path = join(folder, `${base}-${n}.${video.ext}`)
    writeFileAtomic(path, video.buf)
    const entry: VideoEntry = { ...meta, id: `${now}-${meta.key}`, madeAt: now, path }
    this.save({
      ...this.index,
      made: meta.soFar ? this.index.made : [...new Set([...this.index.made, meta.key])],
      videos: [...this.index.videos, entry].slice(-MAX_VIDEOS)
    })
    this.prune(now)
    const { path: _path, ...rest } = entry
    return { ...rest, file: basename(path) }
  }

  /** Where a finished video is, if LevelUp made it and it's still there. */
  videoPath(id: string): string | null {
    const v = this.index.videos.find((x) => x.id === id)
    return v && existsSync(v.path) ? v.path : null
  }

  /** Deletes footage no video needs, then the oldest past the size limit, then any file the index doesn't know. */
  prune(now: number): void {
    if (!existsSync(this.dir)) return
    const needed = new Set(clipsToKeep(this.index.clips, this.index.made, now).map((c: HighlightClip) => c.id))
    let room = this.maxFootage
    const kept: ClipEntry[] = []
    for (const c of [...this.index.clips].sort((a, b) => b.at - a.at)) {
      if (!needed.has(c.id) || (room -= c.bytes) < 0) continue
      kept.push(c)
    }
    if (kept.length !== this.index.clips.length) this.save({ ...this.index, clips: kept.reverse() })
    const names = new Set(kept.map((c) => `${c.id}${EXT}`))
    for (const f of readdirSync(this.dir)) if (f.includes(EXT) && !names.has(f)) rmSync(join(this.dir, f), { force: true })
  }

  /** Deletes the waiting clips. Finished videos stay. */
  removeClips(): void {
    this.save({ ...this.index, clips: [] })
    this.prune(0)
  }

  /** Deletes the clips, the key and the list of videos. The videos themselves are the user's files. */
  removeAll(): void {
    rmSync(this.dir, { recursive: true, force: true })
    this.key = null
    this.index = EMPTY
  }

  private file(id: string): string {
    return join(this.dir, `${id}${EXT}`)
  }

  private getKey(): Buffer {
    if (this.key) return this.key
    const path = join(this.dir, 'key.bin')
    if (existsSync(path)) this.key = this.protector.unprotect(readFileSync(path))
    else {
      const key = randomBytes(32)
      mkdirSync(this.dir, { recursive: true })
      writeFileAtomic(path, this.protector.protect(key))
      this.key = key
    }
    if (this.key.length !== 32) throw new Error('Highlight key is damaged')
    return this.key
  }

  private save(next: Index): void {
    if (next.clips.length + next.videos.length + next.made.length === 0 && !existsSync(this.dir)) return
    mkdirSync(this.dir, { recursive: true })
    writeFileAtomic(join(this.dir, 'index.json'), JSON.stringify(next))
    this.index = next
  }

  private load(): Index {
    try {
      const r = IndexSchema.safeParse(JSON.parse(readFileSync(join(this.dir, 'index.json'), 'utf8')))
      return r.success ? r.data : EMPTY
    } catch {
      return EMPTY
    }
  }
}
