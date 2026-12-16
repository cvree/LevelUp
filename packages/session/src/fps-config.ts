/**
 * No-admin FPS cap (pure): edits the frame-rate limit inside a game's own settings file, which the game reads when
 * it starts. LevelUp applies the cap just before it launches the game and restores the original once the game
 * closes (the original goes in the fps-lock journal first, route 'game_config'). Text in, text out: line endings
 * and every other line are kept exactly. cv chose this route (no admin, no RivaTuner) on 2026-12-16.
 */
export type GameConfigKind = 'overwatch' | 'valorant' | 'marvel_rivals' | 'fortnite' | 'minecraft' | 'cs2'

export interface GameConfigInfo {
  kind: GameConfigKind
  name: string
  /** Where the file usually lives, with Windows env placeholders. Main resolves it. */
  pathHint: string
  /** False until tested on a real PC: the game may ignore or overwrite the file (e.g. cloud-synced settings). */
  verified: boolean
}

/** cv's games first (2026-12-16): Overwatch, Valorant, Marvel Rivals. */
export const GAME_CONFIGS: readonly GameConfigInfo[] = [
  { kind: 'overwatch', name: 'Overwatch 2', pathHint: '%USERPROFILE%\\Documents\\Overwatch\\Settings\\Settings_v0.ini', verified: false },
  { kind: 'valorant', name: 'VALORANT', pathHint: '%LOCALAPPDATA%\\VALORANT\\Saved\\Config\\<account>\\Windows\\RiotUserSettings.ini', verified: false },
  { kind: 'marvel_rivals', name: 'Marvel Rivals', pathHint: '%LOCALAPPDATA%\\Marvel\\Saved\\Config\\Windows\\GameUserSettings.ini', verified: false },
  { kind: 'fortnite', name: 'Fortnite', pathHint: '%LOCALAPPDATA%\\FortniteGame\\Saved\\Config\\WindowsClient\\GameUserSettings.ini', verified: false },
  { kind: 'minecraft', name: 'Minecraft: Java Edition', pathHint: '%APPDATA%\\.minecraft\\options.txt', verified: false },
  { kind: 'cs2', name: 'Counter-Strike 2', pathHint: 'Steam\\userdata\\<id>\\730\\local\\cfg\\cs2_user_convars_0_slot0.vcfg', verified: false }
]

/** Unreal Engine games: the section FrameRateLimit belongs in, if we have to add the line. */
const UE_SECTION: Partial<Record<GameConfigKind, string>> = {
  fortnite: '[/script/fortnitegame.fortgameusersettings]',
  marvel_rivals: '[/script/marvel.marvelgameusersettings]'
}

const eol = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n')
const num = (s: string | undefined): number | null => {
  if (s === undefined) return null
  const n = Number(s.trim())
  return Number.isFinite(n) ? n : null
}

const UE_LIMIT = /^([ \t]*FrameRateLimit[ \t]*=[ \t]*)([^\r\n]*)$/m
const PATTERNS: Record<GameConfigKind, RegExp> = {
  overwatch: /^([ \t]*FrameRateCap[ \t]*=[ \t]*")([^"\r\n]*)(")/m,
  valorant: /^(EAresFloatSettingName::MaxFPS=)([^\r\n]*)$/m,
  marvel_rivals: UE_LIMIT,
  fortnite: /^([ \t]*FrameRateLimit[ \t]*=[ \t]*)([^\r\n]*)$/m,
  minecraft: /^(maxFps:)([^\r\n]*)$/m,
  cs2: /^([ \t]*"fps_max"[ \t]+")([^"\r\n]*)(")/m
}

/** The game's current limit, or null when the file doesn't set one (the game's default applies). */
export function readFpsLimit(kind: GameConfigKind, text: string): number | null {
  return num(PATTERNS[kind].exec(text)?.[2])
}

function formatValue(kind: GameConfigKind, fps: number): string {
  return kind === 'fortnite' || kind === 'marvel_rivals' || kind === 'valorant' ? fps.toFixed(6) : String(Math.round(fps))
}

/**
 * Sets the limit. `fps` null removes LevelUp's line again (used to restore "was not set").
 * Returns null when the file isn't what we expect (then LevelUp leaves it alone and says so).
 */
export function writeFpsLimit(kind: GameConfigKind, text: string, fps: number | null): string | null {
  const re = PATTERNS[kind]
  const nl = eol(text)
  if (re.test(text)) {
    if (fps === null) return text.replace(new RegExp(re.source + '[^\\n]*\\n?', 'm'), '')
    return text.replace(re, (...g: unknown[]) => `${String(g[1])}${formatValue(kind, fps)}${kind === 'cs2' || kind === 'overwatch' ? '"' : ''}`)
  }
  if (fps === null) return text
  const v = formatValue(kind, fps)
  if (kind === 'minecraft') return `${text}${text === '' || text.endsWith('\n') ? '' : nl}maxFps:${v}${nl}`
  const section = UE_SECTION[kind]
  if (section) {
    const at = text.toLowerCase().indexOf(section)
    if (at < 0) return null
    const lineEnd = text.indexOf('\n', at)
    if (lineEnd < 0) return `${text}${nl}FrameRateLimit=${v}${nl}`
    return `${text.slice(0, lineEnd + 1)}FrameRateLimit=${v}${nl}${text.slice(lineEnd + 1)}`
  }
  // Overwatch and Valorant always write their limit line; if it's missing the file isn't what we expect.
  if (kind !== 'cs2') return null
  // cs2: insert inside the "convars" block.
  const m = /^(\s*)"convars"\s*\r?\n\s*\{[^\n]*\n/m.exec(text)
  if (!m) return null
  const pos = m.index + m[0].length
  const indent = `${m[1] ?? ''}\t`
  return `${text.slice(0, pos)}${indent}"fps_max"\t\t"${v}"${nl}${text.slice(pos)}`
}
