/**
 * FPS lock restore journal (pure). Before LevelUp caps a game's frame rate it records the original value here;
 * whatever happens next (finish the set, quit, crash, reboot), these rules decide what must be put back.
 * See docs/spikes/fps-lock.md. The native helper only reads, applies and restores; it never decides.
 */
export type FpsRoute = 'game_config' | 'nvidia_drs' | 'amd_chill' | 'rtss'

export interface FpsLockEntry {
  route: FpsRoute
  /** Lower-case exe name, e.g. "overwatch.exe" (Chill is global, so its entries use "*"). */
  exe: string
  /** The value before LevelUp touched it; null means "was not set". */
  original: number | null
  cap: number
  appliedAt: number
}

export interface FpsLockJournal { version: 1; entries: FpsLockEntry[] }

export const FPS_CAP_MIN = 15
export const FPS_CAP_MAX = 30
/** After this long, a cap is restored no matter what. */
export const FPS_LOCK_MAX_AGE_MS = 12 * 60 * 60_000

export const emptyJournal = (): FpsLockJournal => ({ version: 1, entries: [] })

export function clampCap(fps: number): number {
  return Math.min(FPS_CAP_MAX, Math.max(FPS_CAP_MIN, Math.round(fps)))
}

/**
 * Records a cap. If the same route and exe are already capped, the ORIGINAL value is kept from the first entry:
 * re-capping must never record LevelUp's own cap as the user's original.
 */
export function recordCap(j: FpsLockJournal, e: Omit<FpsLockEntry, 'cap'> & { cap: number }): FpsLockJournal {
  const exe = e.exe.toLowerCase()
  const existing = j.entries.find((x) => x.route === e.route && x.exe === exe)
  const entry: FpsLockEntry = { ...e, exe, cap: clampCap(e.cap), original: existing ? existing.original : e.original }
  return { version: 1, entries: [...j.entries.filter((x) => x !== existing), entry] }
}

/** Entries to restore. `exe` restores one game; omit it to restore everything (quit, startup, panic button). */
export function toRestore(j: FpsLockJournal, exe?: string): FpsLockEntry[] {
  if (!exe) return [...j.entries]
  const name = exe.toLowerCase()
  return j.entries.filter((x) => x.exe === name || (x.route === 'amd_chill' && x.exe === '*'))
}

/** Entries too old to keep, which are restored without asking. */
export function staleEntries(j: FpsLockJournal, now: number): FpsLockEntry[] {
  return j.entries.filter((x) => now - x.appliedAt >= FPS_LOCK_MAX_AGE_MS || x.appliedAt > now + 60_000)
}

/** Removes entries after the helper confirmed (read back) that each one was restored. */
export function markRestored(j: FpsLockJournal, restored: readonly FpsLockEntry[]): FpsLockJournal {
  const done = new Set(restored.map((r) => `${r.route}|${r.exe}`))
  return { version: 1, entries: j.entries.filter((x) => !done.has(`${x.route}|${x.exe}`)) }
}
