import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { CUES, EMPTY_PACK, MAX_CLIP_BYTES, MAX_PACK_BYTES, MAX_TURNS, SoundPackSchema, type CueId, type SoundPack, type SoundPackResult } from '../shared/sounds'
import { writeFileAtomic } from './storage'

/** WAV, MP3, OGG or FLAC, by what the file holds and not by what it's called. */
export function isAudio(b: Uint8Array): boolean {
  const text = (from: number, to: number): string => String.fromCharCode(...b.subarray(from, to))
  return (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') || text(0, 3) === 'ID3' || text(0, 4) === 'OggS' || text(0, 4) === 'fLaC'
    || (b[0] === 0xff && ((b[1] ?? 0) & 0xe6) === 0xe2)
}

const fail = (error: string): SoundPackResult => ({ ok: false, error })

/**
 * Your own sounds (`sound-pack.json`), copied into LevelUp's folder so moving the original breaks nothing. They stay
 * on this PC. Delete all data removes them.
 */
export class SoundPackStore {
  private readonly path: string
  private pack: SoundPack

  constructor(dir: string) {
    this.path = join(dir, 'sound-pack.json')
    this.pack = (existsSync(this.path) ? this.read(this.path) : null) ?? EMPTY_PACK
  }

  get(): SoundPack {
    return this.pack
  }

  /** Swaps the whole pack for the one in this file. */
  load(file: string): SoundPackResult {
    const pack = this.read(file)
    if (!pack) return fail('That file is not a LevelUp sound pack.')
    return this.save(pack)
  }

  /** One more sound file for one moment. */
  addClip(cue: CueId, file: string): SoundPackResult {
    const have = this.pack.clips[cue] ?? []
    if (have.length >= MAX_TURNS) return fail(`That moment has ${MAX_TURNS} sounds already.`)
    try {
      if (statSync(file).size > MAX_CLIP_BYTES) return fail('That file is too big. Pick one under 3 MB.')
      const bytes = readFileSync(file)
      if (!isAudio(bytes)) return fail('LevelUp can play WAV, MP3, OGG and FLAC files. Pick one of those.')
      const name = basename(file, extname(file)).trim().slice(0, 80) || 'My sound'
      return this.save({ ...this.pack, clips: { ...this.pack.clips, [cue]: [...have, { name, data: bytes.toString('base64') }] } })
    } catch {
      return fail("LevelUp couldn't open that file.")
    }
  }

  /** Back to LevelUp's own sound for one moment, or for all of them. `lastOnly` takes back just the newest one. */
  clear(cue: CueId | null, lastOnly = false): SoundPack {
    const clips = { ...this.pack.clips }
    const left = cue && lastOnly ? (clips[cue] ?? []).slice(0, -1) : []
    if (cue && left.length > 0) clips[cue] = left
    else if (cue) delete clips[cue]
    if (cue && Object.keys(clips).length > 0) this.save({ ...this.pack, clips })
    else {
      this.pack = EMPTY_PACK
      if (existsSync(this.path)) rmSync(this.path)
    }
    return this.pack
  }

  private save(pack: SoundPack): SoundPackResult {
    const json = JSON.stringify(pack)
    if (json.length > MAX_PACK_BYTES) return fail('That is more sound than LevelUp can hold. Use shorter clips.')
    writeFileAtomic(this.path, json)
    this.pack = pack
    return { ok: true, pack }
  }

  private read(file: string): SoundPack | null {
    try {
      if (statSync(file).size > MAX_PACK_BYTES) return null
      const r = SoundPackSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
      if (!r.success) return null
      const clips = CUES.flatMap((c) => r.data.clips[c] ?? [])
      return clips.length > 0 && clips.every((c) => isAudio(Buffer.from(c.data.slice(0, 64), 'base64'))) ? r.data : null
    } catch {
      return null
    }
  }
}
