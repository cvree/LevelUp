import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { PRINT_FRAMES, SOUND_BANDS, learnPrint, type GameKey, type SoundPrint } from '@readyup/session'
import { writeFileAtomic } from './storage'

const FrameSchema = z.array(z.number().finite().min(-200).max(50)).length(SOUND_BANDS)
export const StingSchema = z.array(FrameSchema).length(PRINT_FRAMES)
const PrintSchema = z.object({ frames: StingSchema, count: z.number().int().min(1) })
const FileSchema = z.object({ version: z.literal(1), games: z.record(z.string(), z.array(PrintSchema).max(4)) })

/**
 * Learned end-of-match sound prints, per game (`sound-prints.json`). Band loudness only, never audio. Delete all data
 * removes it; an unreadable file is simply relearned.
 */
export class SoundPrintStore {
  private readonly path: string
  private games: Record<string, SoundPrint[]>

  constructor(dir: string) {
    this.path = join(dir, 'sound-prints.json')
    this.games = this.load()
  }

  get(game: GameKey): SoundPrint[] {
    return structuredClone(this.games[game] ?? [])
  }

  learn(game: GameKey, sting: unknown): SoundPrint[] {
    const s = StingSchema.parse(sting)
    this.games = { ...this.games, [game]: learnPrint(this.games[game] ?? [], s) }
    writeFileAtomic(this.path, JSON.stringify({ version: 1, games: this.games }))
    return this.get(game)
  }

  clear(): void {
    this.games = {}
    if (existsSync(this.path)) rmSync(this.path)
  }

  private load(): Record<string, SoundPrint[]> {
    try {
      if (!existsSync(this.path)) return {}
      const r = FileSchema.safeParse(JSON.parse(readFileSync(this.path, 'utf8')))
      return r.success ? r.data.games : {}
    } catch {
      return {}
    }
  }
}
