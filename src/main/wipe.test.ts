import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { wipeLeftovers } from './wipe'

it('removes the loose files and set-aside copies here and in the old Ready Up folder, and nothing it doesn\'t know', () => {
  const root = mkdtempSync(join(tmpdir(), 'lu-wipe-'))
  const dir = join(root, 'LevelUp')
  const old = join(root, 'Ready Up')
  for (const d of [dir, old]) mkdirSync(d)
  for (const f of ['nudge-state.json', 'phone-cert.json', 'window-state.json', 'history.json.corrupt-1766600000000', 'settings.json.4321.tmp', 'overwatch-lock.json', 'Preferences']) writeFileSync(join(dir, f), 'x')
  for (const f of ['history.json', 'settings.json', 'active-session.json', 'window-state.json', 'rank.json.corrupt-1', 'mine.txt']) writeFileSync(join(old, f), 'x')
  wipeLeftovers(dir, old)
  // The FPS lock keeps your own frame rate until Overwatch has it back.
  expect(readdirSync(dir).sort()).toEqual(['Preferences', 'overwatch-lock.json'])
  expect(readdirSync(old)).toEqual(['mine.txt'])
  expect(() => wipeLeftovers(join(root, 'nope'), null)).not.toThrow()
})
