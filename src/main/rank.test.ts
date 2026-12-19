import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RankChange } from '@readyup/session'
import { RankService, RankStore, fetchProfileRanks, type ProfileFetchResult } from './rank'

const dir = (): string => mkdtempSync(join(tmpdir(), 'levelup-rank-'))
const T0 = Date.UTC(2026, 11, 18, 20)

const ICON = 'https://static.playoverwatch.com/images/pages/career/icons'
const page = (tier: string, div: number, season = 21): string =>
  `<div class="mouseKeyboard-view Profile-playerSummary--rankWrapper is-active"><div class="Profile-playerSummary--roleWrapper"><div class="Profile-playerSummary--role"><img src="${ICON}/role/offense.1.svg#icon"></div>` +
  `<img class="Profile-playerSummary--rank" src="${ICON}/rank/Rank_${tier}Tier.2.png"><img class="Profile-playerSummary--rank" src="${ICON}/rank/TierDivision_${div}.3.png"></div></div>` +
  `<blz-section class="stats competitive-view" data-latestherostatrankseasonow2="${season}"></blz-section>`

let server: Server | null = null
afterEach(() => { server?.close(); server = null })

/** A tiny fake of the profile site: BattleTag addresses redirect to a canonical id, like the real one. */
async function fakeProfiles(routes: Record<string, { status: number; body?: string; location?: string }>): Promise<{ base: string; hits: string[] }> {
  const hits: string[] = []
  server = createServer((req, res) => {
    hits.push(req.url ?? '')
    const r = routes[req.url ?? ''] ?? { status: 404 }
    res.writeHead(r.status, { 'Content-Type': 'text/html', ...(r.location ? { Location: r.location } : {}) })
    res.end(r.body ?? '')
  })
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()))
  return { base: `http://127.0.0.1:${(server!.address() as { port: number }).port}`, hits }
}

describe('fetching the career profile', () => {
  it('follows the same-site redirect and reads the ranks', async () => {
    const { base, hits } = await fakeProfiles({
      '/en-us/career/Cv-1234/': { status: 302, location: '/en-us/career/abc%7Cdef/' },
      '/en-us/career/abc%7Cdef/': { status: 200, body: page('Diamond', 3) }
    })
    const r = await fetchProfileRanks('Cv-1234', fetch, base)
    expect(r).toEqual({ outcome: 'ok', ranks: { pc: { damage: { tier: 'diamond', division: 3 } }, console: {}, season: 21 } })
    expect(hits).toEqual(['/en-us/career/Cv-1234/', '/en-us/career/abc%7Cdef/'])
  })
  it('never follows a redirect to another site', async () => {
    const { base } = await fakeProfiles({ '/en-us/career/Cv-1234/': { status: 302, location: 'https://example.com/steal' } })
    expect(await fetchProfileRanks('Cv-1234', fetch, base)).toMatchObject({ outcome: 'error', message: 'redirect left the profile site' })
  })
  it('tells an unknown BattleTag from a private or unranked profile', async () => {
    const { base } = await fakeProfiles({ '/en-us/career/Shy-1111/': { status: 200, body: '<div class="mouseKeyboard-view Profile-playerSummary--rankWrapper"></div>' } })
    expect((await fetchProfileRanks('Nobody-0000', fetch, base)).outcome).toBe('not_found')
    expect((await fetchProfileRanks('Shy-1111', fetch, base)).outcome).toBe('no_ranks')
  })
  it('reports a site that is down without throwing', async () => {
    const { base } = await fakeProfiles({ '/en-us/career/Cv-1234/': { status: 503 } })
    expect((await fetchProfileRanks('Cv-1234', fetch, base)).outcome).toBe('error')
    expect((await fetchProfileRanks('Cv-1234', fetch, 'http://127.0.0.1:1')).outcome).toBe('error')
  })
  it('puts the BattleTag in the address safely', async () => {
    const { hits, base } = await fakeProfiles({})
    await fetchProfileRanks('a/../b?x', fetch, base)
    expect(hits[0]).toBe('/en-us/career/a%2F..%2Fb%3Fx/')
  })
})

describe('rank storage and the service', () => {
  it('persists readings, sets aside a broken file and clears on delete', () => {
    const d = dir()
    const svc = new RankService({ store: new RankStore(d, () => {}, T0), records: () => [], profile: () => ({ enabled: false, battleTag: null, platform: 'pc' }), onChange: () => {}, now: () => T0 })
    svc.setManual({ role: 'support', tier: 'gold', division: 2 })
    expect(new RankStore(d).get().readings).toEqual([{ at: T0, role: 'support', tier: 'gold', division: 2, source: 'manual' }])
    writeFileSync(join(d, 'rank.json'), '{nope')
    const warnings: string[] = []
    expect(new RankStore(d, (m) => warnings.push(m)).get().readings).toEqual([])
    expect(warnings[0]).toMatch(/set aside/)
    expect(readdirSync(d).some((f) => f.startsWith('rank.json.corrupt-'))).toBe(true)
    const s = new RankStore(d)
    s.set({ ...s.get(), readings: [{ at: T0, role: 'tank', tier: 'bronze', division: 5, source: 'manual' }] })
    s.clear()
    expect(existsSync(join(d, 'rank.json'))).toBe(false)
  })
  it('does nothing over the network while profile reading is off', async () => {
    let calls = 0
    const svc = new RankService({
      store: new RankStore(dir()), records: () => [], profile: () => ({ enabled: false, battleTag: 'Cv-1234', platform: 'pc' }),
      fetchRanks: async () => { calls++; return { outcome: 'no_ranks' } }, onChange: () => {}
    })
    await svc.check('manual')
    expect(calls).toBe(0)
  })
  it('reads the profile, reports the promotion, respects the gap and rolls the season over', async () => {
    let now = T0
    let answer: ProfileFetchResult = { outcome: 'ok', ranks: { pc: { damage: { tier: 'gold', division: 2 } }, console: {}, season: 21 } }
    let calls = 0
    const seen: RankChange[][] = []
    const svc = new RankService({
      store: new RankStore(dir(), () => {}, T0), records: () => [], now: () => now,
      profile: () => ({ enabled: true, battleTag: 'Cv-1234', platform: 'pc' }),
      fetchRanks: async () => { calls++; return answer },
      onChange: (_f, c) => seen.push(c)
    })
    let f = await svc.check('start')
    expect(f.season.number).toBe(21)
    expect(f.lastCheck).toEqual({ at: T0, outcome: 'ok' })
    expect(seen.at(-1)?.[0]?.kind).toBe('first')

    now += 5 * 60_000
    await svc.check('match') // too soon after the last check
    expect(calls).toBe(1)

    now += 20 * 60_000
    answer = { outcome: 'ok', ranks: { pc: { damage: { tier: 'platinum', division: 5 } }, console: {}, season: 21 } }
    f = await svc.check('match')
    expect(seen.at(-1)?.map((c) => c.kind)).toEqual(['tier_up'])

    now += 30 * 86_400_000
    answer = { outcome: 'ok', ranks: { pc: { damage: { tier: 'silver', division: 1 } }, console: {}, season: 22 } }
    f = await svc.check('start')
    expect(f.season).toEqual({ number: 22, startedAt: now })
    expect(f.pastSeasons[0]).toMatchObject({ number: 21, peak: { tier: 'platinum', division: 5 } })

    now += 6 * 3_600_000
    answer = { outcome: 'no_ranks' }
    f = await svc.check('start')
    expect(f.lastCheck?.outcome).toBe('no_ranks')
    expect(f.readings.at(-1)?.tier).toBe('silver')
  })
  it('shares one request between overlapping checks', async () => {
    let calls = 0
    const svc = new RankService({
      store: new RankStore(dir()), records: () => [], profile: () => ({ enabled: true, battleTag: 'Cv-1234', platform: 'pc' }),
      fetchRanks: async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return { outcome: 'no_ranks' } }, onChange: () => {}
    })
    await Promise.all([svc.check('manual'), svc.check('manual'), svc.check('start')])
    expect(calls).toBe(1)
  })
})
