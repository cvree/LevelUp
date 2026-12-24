import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_FILES } from './migrate'

/** Small files that no store owns. The FPS lock's state isn't here: it goes by itself once Overwatch has its own limit back. */
const LOOSE_FILES = ['nudge-state.json', 'phone-cert.json', 'window-state.json']
/** Unreadable files that were set aside ("history.json.corrupt-…") and half-written ones still hold your data. */
const COPIES = /\.(corrupt-\d+|\d+\.tmp)$/

/**
 * "Delete everything", the last part: what's left once every store has cleared itself. Only files LevelUp wrote, by
 * name. `legacy` is the old Ready Up folder, whose files were copied over when the app was renamed.
 */
export function wipeLeftovers(userData: string, legacy: string | null): void {
  for (const f of LOOSE_FILES) rmSync(join(userData, f), { force: true })
  removeCopies(userData)
  if (!legacy || !existsSync(legacy)) return
  for (const f of DATA_FILES) rmSync(join(legacy, f), { force: true })
  removeCopies(legacy)
}

function removeCopies(dir: string): void {
  if (!existsSync(dir)) return
  for (const f of readdirSync(dir)) if (COPIES.test(f)) rmSync(join(dir, f), { force: true })
}
