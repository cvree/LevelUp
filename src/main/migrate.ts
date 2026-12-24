import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** The app was called "Ready Up" before it became LevelUp. */
export const LEGACY_DIR_NAME = 'Ready Up'
export const DIR_NAME = 'LevelUp'
/** Written into the new folder once the old data has been copied and checked. */
export const MARKER = 'migrated-from-ready-up.json'
/** The files LevelUp keeps. Chromium's own caches are rebuilt by themselves and aren't copied. */
export const DATA_FILES = ['settings.json', 'history.json', 'active-session.json', 'window-state.json'] as const

/** The old Ready Up folder next to LevelUp's. */
export const legacyDir = (dir: string): string => join(dirname(dir), LEGACY_DIR_NAME)

export type MigrationResult =
  | { kind: 'fresh'; dir: string }
  | { kind: 'already'; dir: string }
  | { kind: 'migrated'; dir: string; files: string[] }
  | { kind: 'failed'; dir: string; error: string }

/**
 * Picks the data folder under `appData` and, the first time LevelUp runs, copies a Ready Up user's data
 * into it. Copy, verify, then mark: the old folder is never changed or deleted, and if anything goes wrong
 * the app keeps using the old folder so nothing is lost.
 */
export function resolveUserData(appData: string): MigrationResult {
  const dir = join(appData, DIR_NAME)
  const legacy = join(appData, LEGACY_DIR_NAME)

  if (existsSync(join(dir, MARKER)) || DATA_FILES.some((f) => existsSync(join(dir, f)))) return { kind: 'already', dir }
  const present = DATA_FILES.filter((f) => existsSync(join(legacy, f)))
  if (present.length === 0) return { kind: 'fresh', dir }

  const staging = join(dir, '.migrating')
  try {
    mkdirSync(staging, { recursive: true })
    for (const f of present) {
      copyFileSync(join(legacy, f), join(staging, f))
      if (!readFileSync(join(staging, f)).equals(readFileSync(join(legacy, f)))) throw new Error(`${f} didn't copy intact`)
    }
    // Only move files into place once every one of them copied intact.
    for (const f of present) renameSync(join(staging, f), join(dir, f))
    rmSync(staging, { recursive: true, force: true })
    writeFileSync(join(dir, MARKER), JSON.stringify({ from: legacy, files: present }, null, 2))
    return { kind: 'migrated', dir, files: [...present] }
  } catch (e) {
    return { kind: 'failed', dir: legacy, error: e instanceof Error ? e.message : String(e) }
  }
}
