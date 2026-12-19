import { describe, expect, it } from 'vitest'
import {
  SEASON_RUNGS, addReadings, emptyRankFile, formatRank, latestByRole, newRankGear, parseBattleTag, parseCareerRanks, peakReading, profileCheckDue,
  profileReadings, rankChange, rankValue, seasonRolledOver, seasonTrack, startSeason, trackLine,
  type RankFile, type RankReading, type SessionRecord
} from '@readyup/session'

const T0 = new Date(2026, 11, 1, 12).getTime()
const DAY = 86_400_000

function rec(at: number, cameraCounted: number, extra: Partial<SessionRecord['move']> = {}): SessionRecord {
  return {
    id: `r${at}${cameraCounted}`, startedAt: at - 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: null }, task: '',
    focus: { measuredMs: 1, targetMs: 1, pauseCount: 0, endedEarly: false }, taskResult: 'done',
    move: { exerciseId: 'push_up', target: 10, cameraCounted, corrections: [], override: null, completedAt: at, ...extra },
    launches: [], matches: []
  }
}
const reading = (tier: RankReading['tier'], division: number, role: RankReading['role'] = 'damage', at = T0 + 1000, source: RankReading['source'] = 'manual'): RankReading => ({ at, role, tier, division, source })
const withReadings = (readings: RankReading[]): RankFile => ({ ...emptyRankFile(T0), readings })

/**
 * A synthetic page shaped like the Overwatch career profile's player summary (class names and icon file names as the
 * live site uses them; no Blizzard content). PC has support and damage ranked, console has tank.
 */
const ICON = 'https://static.playoverwatch.com/images/pages/career/icons'
const role = (name: string, tier: string, div: number): string =>
  `<div class="Profile-playerSummary--roleWrapper "><div class="Profile-playerSummary--role"><img src="${ICON}/role/${name}.f4dbde20.svg#icon"></div>` +
  `<div class="Profile-playerSummary--rankImageWrapper"><img class="Profile-playerSummary--rank" src="${ICON}/rank/Rank_${tier}Tier.305e60dc.png">` +
  `<img class="Profile-playerSummary--rank" src="${ICON}/rank/TierDivision_${div}.a86ba727.png"></div></div>`
const PAGE = `<html lang="en-us"><blz-section class="Profile-masthead"><div class="Profile-player"><div class="Profile-player--info">
  <div class="mouseKeyboard-view Profile-playerSummary--rankWrapper is-active">${role('support', 'Silver', 4)}${role('offense', 'Diamond', 2)}</div>
  <div class="controller-view Profile-playerSummary--rankWrapper">${role('tank', 'Ultimate', 1)}</div>
  </div></div></blz-section><blz-section class="stats competitive-view" data-latestherostatrankseasonow2="21"></blz-section></html>`
const PRIVATE = `<html lang="en-us"><div class="Profile-player--info"><div class="mouseKeyboard-view Profile-playerSummary--rankWrapper is-active"></div><div class="controller-view Profile-playerSummary--rankWrapper"></div></div></html>`

describe('reading the career profile', () => {
  it('finds each role per platform, maps Offense to damage and the Ultimate icon to Champion, and reads the season', () => {
    expect(parseCareerRanks(PAGE)).toEqual({
      pc: { support: { tier: 'silver', division: 4 }, damage: { tier: 'diamond', division: 2 } },
      console: { tank: { tier: 'champion', division: 1 } },
      season: 21
    })
  })
  it('handles the other icon file name styles and inline SVG role icons', () => {
    const page = `<div class="mouseKeyboard-view Profile-playerSummary--rankWrapper"><div class="Profile-playerSummary--roleWrapper"><svg class="Profile-playerSummary--role"><use xlink:href="${ICON}/role/TANK.abc.SVG#ICON"></use></svg>` +
      `<img class="Profile-playerSummary--rank" src="${ICON}/rank/GrandmasterTier-3-e55e61f68f.png"><img class="Profile-playerSummary--rank" src="${ICON}/rank/TierDivision_3-a1b2.png"></div></div>`
    expect(parseCareerRanks(page).pc).toEqual({ tank: { tier: 'grandmaster', division: 3 } })
  })
  it('a private or unranked profile has no ranks', () => {
    expect(parseCareerRanks(PRIVATE)).toEqual({ pc: {}, console: {}, season: null })
    expect(parseCareerRanks('<html>nothing here</html>')).toEqual({ pc: {}, console: {}, season: null })
  })
  it('turns one platform into readings marked as from the profile', () => {
    const r = profileReadings(parseCareerRanks(PAGE), 'pc', T0)
    expect(r).toEqual([
      { at: T0, role: 'damage', tier: 'diamond', division: 2, source: 'profile' },
      { at: T0, role: 'support', tier: 'silver', division: 4, source: 'profile' }
    ])
  })
})

describe('ranks', () => {
  it('orders every division from Bronze 5 to Champion 1', () => {
    expect(rankValue({ tier: 'bronze', division: 5 })).toBe(0)
    expect(rankValue({ tier: 'bronze', division: 1 })).toBe(4)
    expect(rankValue({ tier: 'silver', division: 5 })).toBe(5)
    expect(rankValue({ tier: 'champion', division: 1 })).toBe(44)
    expect(formatRank({ tier: 'emerald', division: 3 })).toBe('Emerald 3')
  })
  it('accepts BattleTags with # or -, and rejects anything else', () => {
    expect(parseBattleTag('Cvee#1234')).toBe('Cvee-1234')
    expect(parseBattleTag(' Kindness - 11556 ')).toBe('Kindness-11556')
    expect(parseBattleTag('Zoë#21234')).toBe('Zoë-21234')
    expect(parseBattleTag('ab#1234')).toBeNull()
    expect(parseBattleTag('Cv#12')).toBeNull()
    expect(parseBattleTag('../../etc#1234')).toBeNull()
    expect(parseBattleTag('Cv 1234')).toBeNull()
  })
  it('says how a reading changed against the last one for that role', () => {
    const prev = [reading('gold', 3, 'damage', T0), reading('silver', 1, 'tank', T0)]
    expect(rankChange(prev, reading('gold', 2)).kind).toBe('promoted')
    expect(rankChange(prev, reading('platinum', 5)).kind).toBe('tier_up')
    expect(rankChange(prev, reading('gold', 4)).kind).toBe('down')
    expect(rankChange(prev, reading('gold', 3)).kind).toBe('same')
    expect(rankChange(prev, reading('bronze', 1, 'support')).kind).toBe('first')
  })
  it('only stores a reading when something changed, but keeps a profile reading that confirms a typed one', () => {
    let f = withReadings([reading('gold', 3, 'damage', T0)])
    const same = addReadings(f, [reading('gold', 3, 'damage', T0 + 1)])
    expect(same.file.readings).toHaveLength(1)
    expect(same.changes).toEqual([])
    f = addReadings(f, [reading('gold', 3, 'damage', T0 + 2, 'profile')]).file
    expect(f.readings).toHaveLength(2)
  })
  it('peak is the best reading, latest by role is newest first', () => {
    const rs = [reading('gold', 1, 'damage', T0), reading('platinum', 4, 'support', T0 + 1), reading('gold', 2, 'damage', T0 + 2)]
    expect(peakReading(rs)?.tier).toBe('platinum')
    expect(latestByRole(rs).map((r) => `${r.role} ${formatRank(r)}`)).toEqual(['damage Gold 2', 'support Platinum 4'])
  })
})

describe('the season track', () => {
  it('has one rung per tier, with season reps rising all the way', () => {
    expect(SEASON_RUNGS.map((r) => r.tier)).toEqual(['bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'grandmaster', 'champion'])
    for (let i = 1; i < SEASON_RUNGS.length; i++) expect(SEASON_RUNGS[i]!.reps).toBeGreaterThan(SEASON_RUNGS[i - 1]!.reps)
  })
  it('wears a rung only when the rank and the reps both reach it', () => {
    const f = withReadings([reading('diamond', 4)])
    const t = seasonTrack(f, [rec(T0 + DAY, 300)], 'best', 'grandmaster')
    expect(t.rankRung).toBe(5) // diamond
    expect(t.gymRung).toBe(2) // 300 reps: gold
    expect(t.worn).toEqual(['sweatbands', 'chain', 'kicks'])
    expect(t.rungs[3]).toMatchObject({ tier: 'platinum', rankReached: true, gymReached: false, worn: false })
  })
  it('counts only camera-counted reps since the season started', () => {
    const f = { ...withReadings([reading('master', 1)]), season: { number: null, startedAt: T0 } }
    const records = [rec(T0 - DAY, 5000), rec(T0 + DAY, 90, { override: { at: 0, reason: 'other', choice: 'self_report', selfReported: 500 } }), rec(T0 + 2 * DAY, 20)]
    expect(seasonTrack(f, records, 'best', 'master').reps).toBe(110)
  })
  it('follows one role when asked', () => {
    const f = withReadings([reading('diamond', 1, 'damage'), reading('silver', 2, 'tank')])
    expect(seasonTrack(f, [], 'tank', 'gold').peak?.tier).toBe('silver')
    expect(seasonTrack(f, [], 'best', 'gold').peak?.tier).toBe('diamond')
    expect(seasonTrack(f, [], 'support', 'gold').peak).toBeNull()
  })
  it('keeps gear after a derank: the rank lane uses the season peak', () => {
    const f = withReadings([reading('gold', 1, 'damage', T0 + 1), reading('silver', 3, 'damage', T0 + 2)])
    expect(seasonTrack(f, [rec(T0 + DAY, 400)], 'best', 'gold').worn).toContain('kicks')
  })
  it('names the lane that is behind, and what to do next', () => {
    const unit = 'push-ups'
    expect(trackLine(seasonTrack(withReadings([]), [], 'best', 'gold'), unit)).toMatch(/Add your rank/)
    expect(trackLine(seasonTrack(withReadings([reading('diamond', 4)]), [rec(T0 + DAY, 300)], 'best', 'gold'), unit))
      .toBe('Your rank says Diamond. Your body says Gold. 150 more push-ups to wear the platinum shoulder pads.')
    expect(trackLine(seasonTrack(withReadings([reading('silver', 4)]), [rec(T0 + DAY, 800)], 'best', 'gold'), unit))
      .toBe('Your body is Emerald-ready. Climb to Gold to wear the gold kicks.')
    expect(trackLine(seasonTrack(withReadings([reading('bronze', 2)]), [rec(T0 + DAY, 10)], 'best', 'gold'), unit))
      .toBe('Your rank says Bronze. Your body says gym rat. 15 more push-ups to wear the bronze sweatbands.')
    expect(trackLine(seasonTrack(withReadings([reading('silver', 2)]), [rec(T0 + DAY, 120)], 'best', 'gold'), unit))
      .toBe('Next: gold kicks. Reach Gold and 250 season push-ups (130 to go).')
    expect(trackLine(seasonTrack(withReadings([reading('champion', 1)]), [rec(T0 + DAY, 3000)], 'best', 'gold'), unit)).toMatch(/Every piece of gear/)
  })
  it('lists the gear that just went on', () => {
    const f = withReadings([reading('platinum', 3)])
    const before = seasonTrack(f, [rec(T0 + DAY, 240)], 'best', 'gold')
    const after = seasonTrack(f, [rec(T0 + DAY, 240), rec(T0 + 2 * DAY, 30)], 'best', 'gold')
    expect(newRankGear(before, after)).toEqual(['Gold kicks'])
  })
})

describe('seasons', () => {
  it('closes a season into its history and starts the new one empty', () => {
    const f = { ...withReadings([reading('gold', 2)]), season: { number: 20, startedAt: T0 } }
    const n = startSeason(f, [rec(T0 + DAY, 300)], T0 + 60 * DAY, 21)
    expect(n.season).toEqual({ number: 21, startedAt: T0 + 60 * DAY })
    expect(n.pastSeasons).toEqual([{ number: 20, startedAt: T0, endedAt: T0 + 60 * DAY, peak: f.readings[0], reps: 300, worn: 3 }])
    expect(seasonTrack(n, [rec(T0 + DAY, 300)], 'best', 'gold')).toMatchObject({ peak: null, reps: 0, worn: [] })
  })
  it('the first track counts the last two weeks of reps, from local midnight', () => {
    const f = emptyRankFile(T0)
    expect(f.season.startedAt).toBe(new Date(2026, 10, 17).getTime())
    expect(seasonTrack(f, [rec(T0 - 13 * DAY, 30), rec(T0 - 15 * DAY, 900)], 'best', 'gold').reps).toBe(30)
  })
  it('an empty season leaves no history behind', () => {
    expect(startSeason(emptyRankFile(T0), [], T0 + DAY, null).pastSeasons).toEqual([])
  })
  it('rolls over only when the profile shows a later season than the one we know', () => {
    const f = { ...emptyRankFile(T0), season: { number: 20, startedAt: T0 } }
    expect(seasonRolledOver(f, 21)).toBe(true)
    expect(seasonRolledOver(f, 20)).toBe(false)
    expect(seasonRolledOver(f, null)).toBe(false)
    expect(seasonRolledOver(emptyRankFile(T0), 21)).toBe(false)
  })
  it('checks the profile rarely: on start every 6 hours, after a match every 20 minutes, by hand every 30 seconds', () => {
    expect(profileCheckDue(null, T0, 'start')).toBe(true)
    expect(profileCheckDue(T0, T0 + 5 * 3_600_000, 'start')).toBe(false)
    expect(profileCheckDue(T0, T0 + 6 * 3_600_000, 'start')).toBe(true)
    expect(profileCheckDue(T0, T0 + 10 * 60_000, 'match')).toBe(false)
    expect(profileCheckDue(T0, T0 + 20 * 60_000, 'match')).toBe(true)
    expect(profileCheckDue(T0, T0 + 10_000, 'manual')).toBe(false)
    expect(profileCheckDue(T0, T0 + 30_000, 'manual')).toBe(true)
  })
})
