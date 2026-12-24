import { z } from 'zod'

/** Every moment that has a sound. The Sound board in Settings shows them in this order. */
export const CUES = ['tap', 'swoosh', 'start', 'rep', 'streak', 'miss', 'done', 'rankup', 'launch', 'skip', 'hold'] as const
export type CueId = (typeof CUES)[number]
export const CueSchema = z.enum(CUES)

export const SfxSchema = z.object({ on: z.boolean(), /** 0 to 100. */ volume: z.number().int().min(0).max(100) })
export type Sfx = z.infer<typeof SfxSchema>
export const DEFAULT_SFX: Sfx = { on: true, volume: 60 }

/** One of your own sounds: long enough for a victory theme, small enough to stay light. */
export const MAX_CLIP_BYTES = 3 * 1024 * 1024
export const MAX_PACK_BYTES = 24 * 1024 * 1024

const ClipSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** The audio file itself, base64. */
  data: z.string().min(16).max(Math.ceil(MAX_CLIP_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/)
})

/** A sound pack: one file (`.levelup-sounds`) with a clip for any of the moments. The rest keep LevelUp's own sound. */
export const SoundPackSchema = z.object({
  version: z.literal(1),
  name: z.string().trim().min(1).max(60),
  clips: z.partialRecord(CueSchema, ClipSchema)
})
export type SoundPack = z.infer<typeof SoundPackSchema>
export const EMPTY_PACK: SoundPack = { version: 1, name: 'My sounds', clips: {} }

export type SoundPackResult = { ok: true; pack: SoundPack } | { ok: false; error: string | null }
