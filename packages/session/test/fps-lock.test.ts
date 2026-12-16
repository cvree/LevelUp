import { describe, expect, it } from 'vitest'
import { FPS_LOCK_MAX_AGE_MS, clampCap, emptyJournal, markRestored, recordCap, staleEntries, toRestore } from '@readyup/session'

const T = 1_765_000_000_000

describe('FPS lock journal', () => {
  it('keeps caps between 15 and 30', () => {
    expect([5, 15, 22.4, 30, 144].map(clampCap)).toEqual([15, 15, 22, 30, 30])
  })

  it("never records LevelUp's own cap as the user's original", () => {
    let j = recordCap(emptyJournal(), { route: 'nvidia_drs', exe: 'Overwatch.exe', original: 141, cap: 20, appliedAt: T })
    j = recordCap(j, { route: 'nvidia_drs', exe: 'overwatch.exe', original: 20, cap: 15, appliedAt: T + 1000 })
    expect(j.entries).toEqual([{ route: 'nvidia_drs', exe: 'overwatch.exe', original: 141, cap: 15, appliedAt: T + 1000 }])
  })

  it('restores one game, or everything, and a global Chill cap with any game', () => {
    let j = recordCap(emptyJournal(), { route: 'nvidia_drs', exe: 'a.exe', original: null, cap: 20, appliedAt: T })
    j = recordCap(j, { route: 'rtss', exe: 'b.exe', original: 0, cap: 20, appliedAt: T })
    j = recordCap(j, { route: 'amd_chill', exe: '*', original: 240, cap: 20, appliedAt: T })
    expect(toRestore(j, 'A.EXE').map((e) => e.exe)).toEqual(['a.exe', '*'])
    expect(toRestore(j)).toHaveLength(3)
  })

  it('forces a restore after 12 hours, or if the clock is clearly wrong', () => {
    const j = recordCap(emptyJournal(), { route: 'rtss', exe: 'g.exe', original: 0, cap: 20, appliedAt: T })
    expect(staleEntries(j, T + FPS_LOCK_MAX_AGE_MS - 1)).toEqual([])
    expect(staleEntries(j, T + FPS_LOCK_MAX_AGE_MS)).toHaveLength(1)
    expect(staleEntries(j, T - 3_600_000)).toHaveLength(1)
  })

  it('drops only what was confirmed restored', () => {
    let j = recordCap(emptyJournal(), { route: 'rtss', exe: 'a.exe', original: 0, cap: 20, appliedAt: T })
    j = recordCap(j, { route: 'rtss', exe: 'b.exe', original: 0, cap: 20, appliedAt: T })
    j = markRestored(j, toRestore(j, 'a.exe'))
    expect(j.entries.map((e) => e.exe)).toEqual(['b.exe'])
  })
})
