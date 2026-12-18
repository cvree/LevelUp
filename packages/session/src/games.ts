/**
 * Known games (pure). Which process means a game is running, how to tell it's installed, and how to launch it.
 * The main process gathers the raw facts (Steam's own manifests, Start Menu and desktop shortcut names, the
 * Windows "installed apps" names, the process list) and these rules decide. Nothing here reads the disk.
 */
export type GameKey = 'overwatch2' | 'valorant' | 'marvel_rivals' | 'cs2' | 'apex' | 'fortnite'

/**
 * Where LevelUp learns that a match ended without touching the game: a local client API, the end-of-match banner
 * on screen (read from a tiny in-memory thumbnail), or nothing (the game closing, or your hotkey).
 */
export type MatchSource = 'riot_local' | 'screen' | 'none'

export interface KnownGame {
  key: GameKey
  name: string
  /** Lower-case process image names. */
  exes: readonly string[]
  steamAppId?: number
  /** Lower-case shortcut names (no extension) the launchers create in the Start Menu or on the desktop. */
  shortcuts: readonly string[]
  /** Lower-case "installed apps" display names, plus the launcher link to use when one matches. */
  installed?: { names: readonly string[]; url: string; via: string }
  matchSource: MatchSource
}

export const KNOWN_GAMES: readonly KnownGame[] = [
  {
    key: 'overwatch2', name: 'Overwatch 2', exes: ['overwatch.exe'], steamAppId: 2357570, shortcuts: ['overwatch', 'overwatch 2'],
    installed: { names: ['overwatch', 'overwatch 2'], url: 'battlenet://Pro', via: 'Battle.net' }, matchSource: 'screen'
  },
  { key: 'valorant', name: 'VALORANT', exes: ['valorant-win64-shipping.exe'], shortcuts: ['valorant'], matchSource: 'riot_local' },
  { key: 'marvel_rivals', name: 'Marvel Rivals', exes: ['marvel-win64-shipping.exe', 'marvelrivals_launcher.exe'], steamAppId: 2767030, shortcuts: ['marvel rivals', 'marvelrivals'], matchSource: 'screen' },
  { key: 'cs2', name: 'Counter-Strike 2', exes: ['cs2.exe'], steamAppId: 730, shortcuts: ['counter-strike 2'], matchSource: 'none' },
  { key: 'apex', name: 'Apex Legends', exes: ['r5apex.exe', 'r5apex_dx12.exe'], steamAppId: 1172470, shortcuts: ['apex legends'], matchSource: 'none' },
  { key: 'fortnite', name: 'Fortnite', exes: ['fortniteclient-win64-shipping.exe'], shortcuts: ['fortnite'], matchSource: 'none' }
]

export function knownGame(key: GameKey): KnownGame {
  const g = KNOWN_GAMES.find((x) => x.key === key)
  if (!g) throw new Error(`Unknown game ${key}`)
  return g
}

/** The first known game in the process list (lower-case image names), or null. */
export function runningGame(processes: readonly string[]): KnownGame | null {
  const set = new Set(processes.map((p) => p.toLowerCase()))
  return KNOWN_GAMES.find((g) => g.exes.some((e) => set.has(e))) ?? null
}

/** Which known game a saved game entry is (by its name or launch link), or null. */
export function gameKeyFor(game: { name: string; target: string }): GameKey | null {
  const t = game.target.toLowerCase()
  const n = game.name.toLowerCase()
  for (const g of KNOWN_GAMES) {
    if (g.steamAppId && t.includes(`rungameid/${g.steamAppId}`)) return g.key
    if (g.installed && t.startsWith(g.installed.url.toLowerCase())) return g.key
    if (g.shortcuts.some((s) => n === s || n.startsWith(`${s} `) || n.startsWith(`${s}(`) || t.endsWith(`\\${s}.lnk`) || t.endsWith(`\\${s}.url`))) return g.key
  }
  return null
}

export interface InstallFacts {
  /** App ids from Steam's appmanifest_<id>.acf files, across every Steam library. */
  steamAppIds: readonly number[]
  /** Start Menu and desktop shortcuts. `url` is the link inside a .url file, when it has one. */
  shortcuts: ReadonlyArray<{ name: string; path: string; url?: string }>
  /** Display names from Windows' installed apps list. */
  installedNames: readonly string[]
}

export interface DetectedGame {
  key: GameKey
  name: string
  kind: 'file' | 'url'
  target: string
  /** Which launcher or shortcut it came from, shown to the person. */
  via: string
}

const LINK_SCHEMES = /^(steam|battlenet|com\.epicgames\.launcher|riotclient|uplay|origin2):/i

/** Installed known games, each with the best way to launch it: a Steam link, then a shortcut, then a launcher link. */
export function detectInstalled(f: InstallFacts): DetectedGame[] {
  const steam = new Set(f.steamAppIds)
  const installed = new Set(f.installedNames.map((n) => n.trim().toLowerCase()))
  const out: DetectedGame[] = []
  for (const g of KNOWN_GAMES) {
    if (g.steamAppId && steam.has(g.steamAppId)) {
      out.push({ key: g.key, name: g.name, kind: 'url', target: `steam://rungameid/${g.steamAppId}`, via: 'Steam' })
      continue
    }
    const sc = f.shortcuts.find((s) => g.shortcuts.includes(s.name.trim().toLowerCase()) && /\.(lnk|url)$/i.test(s.path))
    if (sc) {
      if (sc.url && LINK_SCHEMES.test(sc.url) && !/\s/.test(sc.url)) out.push({ key: g.key, name: g.name, kind: 'url', target: sc.url, via: 'Shortcut' })
      else if (sc.path.toLowerCase().endsWith('.lnk')) out.push({ key: g.key, name: g.name, kind: 'file', target: sc.path, via: 'Shortcut' })
      if (out.at(-1)?.key === g.key) continue
    }
    if (g.installed && g.installed.names.some((n) => installed.has(n))) {
      out.push({ key: g.key, name: g.name, kind: 'url', target: g.installed.url, via: g.installed.via })
    }
  }
  return out
}

/** Library folders from Steam's libraryfolders.vdf ("path" entries), with escaped backslashes undone. */
export function parseSteamLibraries(vdf: string): string[] {
  const out: string[] = []
  for (const m of vdf.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)) out.push((m[1] ?? '').replace(/\\\\/g, '\\'))
  return out
}

/** App id from an "appmanifest_<id>.acf" file name, or null. */
export function steamAppIdFromManifest(fileName: string): number | null {
  const m = /^appmanifest_(\d+)\.acf$/i.exec(fileName)
  return m ? Number(m[1]) : null
}

/** The link inside a Windows .url file ("URL=…" in its [InternetShortcut] section), or null. */
export function urlFromShortcutFile(text: string): string | null {
  const m = /^URL=(.+)$/im.exec(text)
  return m ? (m[1] ?? '').trim() : null
}
