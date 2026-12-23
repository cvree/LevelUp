import { describe, expect, it } from 'vitest'
import { fighterParts } from '../../packages/session/src/fighter'
import { formatGymRank } from '../../packages/session/src/gym-rank'
import { WidgetStateSchema } from '../../src/shared/ipc'
import { beats } from '../src/match'
import { SHOW_MAX, SKIP_MAX, firstSet, night, season, seasonLine, widgetState } from '../src/model'

// The home page's what-ifs run on the app's own rules. These hold the page to its story if those rules change.
describe('home page: after a match', () => {
  it('a loss costs more reps and pays more, a skip costs SR and a division', () => {
    const [won, lost, dodged] = [night('won'), night('lost'), night('dodged')]
    expect([won.reps, lost.reps, dodged.reps]).toEqual([8, 15, 15])
    expect(lost.sr).toBeGreaterThan(won.sr)
    expect(won.sr).toBeGreaterThan(0)
    expect(dodged.sr).toBe(-15)
    expect(won.before.placed).toBe(true)
    expect(beats('dodged', dodged)[1]).toContain(`${formatGymRank(dodged.before)} becomes ${formatGymRank(dodged.after)}`)
    expect(beats('lost', lost)[2]).toContain('Paying off a loss')
    expect(beats('won', won)[2]).not.toContain('Paying off a loss')
  })

  it('feeds the stream widget exactly what the app would', () => {
    for (const e of ['won', 'lost', 'dodged'] as const) {
      const n = night(e)
      for (const at of ['owed', 'moving', 'done'] as const) {
        const s = widgetState(n, at, at === 'owed' || e === 'dodged' ? 0 : n.reps, 1)
        expect(WidgetStateSchema.parse(s)).toEqual(s)
      }
    }
    expect(widgetState(night('dodged'), 'done', 0, 1).lastSet).toMatchObject({ skipped: true, sr: -15 })
    expect(widgetState(night('lost'), 'done', 15, 1).lastSet).toMatchObject({ flawless: true })
  })
})

describe('home page: show up, or don\'t', () => {
  it('starts from bones and grows', () => {
    const none = season(0, 0)
    expect([none.shown, none.progress.level, none.rank.placed]).toEqual([0, 1, false])
    const week = season(7, 0)
    expect(week.progress.streak).toBe(7)
    expect(week.rank.placed).toBe(true)
    expect(season(SHOW_MAX, 0).shown).toBe(12)
  })

  it('skipping breaks the streak, shrinks the fighter and drops the rank', () => {
    const before = season(60, 0)
    const after = season(60, 14)
    expect(after.progress.streak).toBe(0)
    expect(after.rank.sr).toBeLessThan(before.rank.sr)
    expect(after.lost).toContain('Six-pack')
    expect(seasonLine(60, 14, after)).toContain('six-pack')
    expect(season(60, SKIP_MAX).shown).toBeLessThanOrEqual(after.shown)
  })

  it('one set of push-ups grows the first muscles, as the page says', () => {
    const p = fighterParts(firstSet(3))
    expect(p.biceps).toBeGreaterThan(0)
    expect(p.pecs).toBeGreaterThan(0)
    expect(p.quads).toBe(0)
  })
})
