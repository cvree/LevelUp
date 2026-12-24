import { execFile } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { detectInstalled, gameKeyFor, parseSteamLibraries, steamAppIdFromManifest, urlFromShortcutFile, type DetectedGame, type InstallFacts } from '@readyup/session'
import { system32 } from './windows-info'

/**
 * Finds installed games, read-only and local: Steam's own manifests, Start Menu and desktop shortcut names, and the
 * names in Windows' installed apps list. No admin, no network, nothing outside these folders and registry keys.
 * The rules that decide live in packages/session/src/games.ts.
 */
function regQuery(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(system32('reg.exe'), ['query', ...args], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => resolve(err ? '' : out))
  })
}

/** "    Name    REG_SZ    Value" lines from reg.exe output. */
export function regValues(out: string, name: string): string[] {
  const re = new RegExp(`^\\s+${name}\\s+REG_(?:EXPAND_)?SZ\\s+(.+)$`, 'gim')
  return [...out.matchAll(re)].map((m) => (m[1] ?? '').trim()).filter(Boolean)
}

function safeList(dir: string): string[] {
  try { return readdirSync(dir) } catch { return [] }
}

/** Shortcut files under a folder, two levels deep (Start Menu\Programs\<Launcher>\Game.lnk). */
function shortcutsIn(dir: string, depth = 2): InstallFacts['shortcuts'] {
  const out: Array<{ name: string; path: string; url?: string }> = []
  for (const name of safeList(dir)) {
    const p = join(dir, name)
    if (/\.(lnk|url)$/i.test(name)) {
      const entry: { name: string; path: string; url?: string } = { name: name.replace(/\.(lnk|url)$/i, ''), path: p }
      if (/\.url$/i.test(name)) {
        try { entry.url = urlFromShortcutFile(readFileSync(p, 'utf8').slice(0, 4096)) ?? undefined } catch { /* unreadable: name only */ }
      }
      out.push(entry)
    } else if (depth > 0) {
      try { if (statSync(p).isDirectory()) out.push(...shortcutsIn(p, depth - 1)) } catch { /* skip */ }
    }
  }
  return out
}

async function steamAppIds(): Promise<number[]> {
  const reg = regValues(await regQuery(['HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']), 'SteamPath')[0]
  const root = (reg ?? 'C:\\Program Files (x86)\\Steam').replace(/\//g, '\\')
  const libs = new Set([root])
  const vdf = join(root, 'steamapps', 'libraryfolders.vdf')
  if (existsSync(vdf)) for (const l of parseSteamLibraries(readFileSync(vdf, 'utf8'))) libs.add(l)
  const ids: number[] = []
  for (const lib of libs) for (const f of safeList(join(lib, 'steamapps'))) {
    const id = steamAppIdFromManifest(f)
    if (id !== null) ids.push(id)
  }
  return ids
}

async function installedNames(): Promise<string[]> {
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ]
  const outs = await Promise.all(keys.map((k) => regQuery([k, '/s', '/v', 'DisplayName'])))
  return outs.flatMap((o) => regValues(o, 'DisplayName'))
}

export async function gatherInstallFacts(env: NodeJS.ProcessEnv = process.env): Promise<InstallFacts> {
  if (process.platform !== 'win32') return { steamAppIds: [], shortcuts: [], installedNames: [] }
  const dirs = [
    env.ProgramData && join(env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    env.APPDATA && join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    env.USERPROFILE && join(env.USERPROFILE, 'Desktop'),
    env.PUBLIC && join(env.PUBLIC, 'Desktop'),
    env.OneDrive && join(env.OneDrive, 'Desktop')
  ].filter((d): d is string => Boolean(d))
  const [ids, names] = await Promise.all([steamAppIds().catch(() => []), installedNames().catch(() => [])])
  return { steamAppIds: ids, shortcuts: dirs.flatMap((d) => shortcutsIn(d)), installedNames: names }
}

/** Installed known games. Tests pass the facts in a JSON file. */
export async function detectGames(factsFile?: string): Promise<DetectedGame[]> {
  if (factsFile) {
    try { return detectInstalled(JSON.parse(readFileSync(factsFile, 'utf8')) as InstallFacts) } catch { return [] }
  }
  return detectInstalled(await gatherInstallFacts())
}

interface SavedGame { id: string; name: string; kind: 'file' | 'url'; target: string }

/**
 * Adds detected games the person doesn't already have (same known game or same link), up to 20 in all.
 * Never changes which game is the default: that stays the person's choice.
 */
export function mergeDetected<G extends SavedGame>(games: readonly G[], found: readonly DetectedGame[], newId: () => string): { games: SavedGame[]; added: string[] } {
  const next: SavedGame[] = [...games]
  const added: string[] = []
  for (const d of found) {
    if (next.length >= 20) break
    if (next.some((g) => g.target.toLowerCase() === d.target.toLowerCase() || gameKeyFor(g) === d.key)) continue
    next.push({ id: newId(), name: d.name, kind: d.kind, target: d.target })
    added.push(d.name)
  }
  return { games: next, added }
}
