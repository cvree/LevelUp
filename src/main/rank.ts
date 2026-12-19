import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  RankFileSchema, addReadings, emptyRankFile, parseCareerRanks, profileCheckDue, profileReadings, seasonRolledOver, startSeason,
  type OwPlatform, type ProfileRanks, type RankChange, type RankFile, type RankReading, type SessionRecord
} from '@readyup/session'
import { writeFileAtomic } from './storage'

/**
 * Overwatch rank for the season track (`rank.json`). Readings come from the player typing them in or, only when they
 * switch it on, from their own public career profile on overwatch.blizzard.com. Nothing else is ever contacted, nothing
 * is sent but the BattleTag in the page address, and the game itself is never touched.
 */
export const OW_PROFILE_HOST = 'https://overwatch.blizzard.com'
const PROFILE_PATH = '/en-us/career/'
const MAX_BYTES = 4 * 1024 * 1024
const TIMEOUT_MS = 15_000

export type ProfileOutcome = 'ok' | 'not_found' | 'no_ranks' | 'error'
export type ProfileFetchResult = { outcome: 'ok'; ranks: ProfileRanks } | { outcome: Exclude<ProfileOutcome, 'ok'>; message?: string }

type Fetch = typeof fetch

/**
 * Fetches and reads one career profile. Redirects are followed by hand (Blizzard sends a BattleTag address on to its
 * canonical one) and only while they stay on the same host. A page with no ranks means a private profile or no
 * competitive games this season; the two look the same from outside, so the copy names both.
 */
export async function fetchProfileRanks(battleTag: string, http: Fetch = fetch, host: string = OW_PROFILE_HOST): Promise<ProfileFetchResult> {
  const origin = new URL(host).origin
  let url = `${origin}${PROFILE_PATH}${encodeURIComponent(battleTag)}/`
  try {
    for (let hop = 0; hop < 4; hop++) {
      const res = await http(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'text/html', 'Accept-Language': 'en-US' }
      })
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location')
        if (!next) return { outcome: 'error', message: 'redirect without a location' }
        const target = new URL(next, url)
        if (target.origin !== origin) return { outcome: 'error', message: 'redirect left the profile site' }
        url = target.toString()
        continue
      }
      if (res.status === 404) return { outcome: 'not_found' }
      if (!res.ok) return { outcome: 'error', message: `profile site answered ${res.status}` }
      const len = Number(res.headers.get('content-length') ?? '0')
      if (len > MAX_BYTES) return { outcome: 'error', message: 'profile page too large' }
      const html = (await res.text()).slice(0, MAX_BYTES)
      const ranks = parseCareerRanks(html)
      const any = Object.keys(ranks.pc).length + Object.keys(ranks.console).length > 0
      return any ? { outcome: 'ok', ranks } : { outcome: 'no_ranks' }
    }
    return { outcome: 'error', message: 'too many redirects' }
  } catch (e) {
    return { outcome: 'error', message: (e as Error).name === 'TimeoutError' ? 'the profile site took too long' : 'could not reach the profile site' }
  }
}

export class RankStore {
  private readonly path: string
  private data: RankFile

  constructor(dir: string, private readonly onWarning: (m: string) => void = () => {}, now: number = Date.now()) {
    this.path = join(dir, 'rank.json')
    this.data = this.load(now)
  }

  get(): RankFile {
    return structuredClone(this.data)
  }

  set(file: RankFile): RankFile {
    this.data = RankFileSchema.parse(file)
    writeFileAtomic(this.path, JSON.stringify(this.data, null, 2))
    return this.get()
  }

  clear(now: number = Date.now()): void {
    this.data = emptyRankFile(now)
    if (existsSync(this.path)) rmSync(this.path)
  }

  private load(now: number): RankFile {
    if (!existsSync(this.path)) return emptyRankFile(now)
    try {
      const r = RankFileSchema.safeParse(JSON.parse(readFileSync(this.path, 'utf8')))
      if (r.success) return r.data
    } catch { /* set aside below */ }
    const backup = `${this.path}.corrupt-${now}`
    try { renameSync(this.path, backup) } catch { /* ignore */ }
    this.onWarning(`rank.json was unreadable and was set aside as ${backup.split(/[\\/]/).pop()}`)
    return emptyRankFile(now)
  }
}

export interface RankServiceDeps {
  store: RankStore
  records: () => SessionRecord[]
  /** The player's profile choice, read fresh each time. */
  profile: () => { enabled: boolean; battleTag: string | null; platform: OwPlatform }
  fetchRanks?: (battleTag: string) => Promise<ProfileFetchResult>
  onChange: (file: RankFile, changes: RankChange[]) => void
  onEvent?: (type: string, data: Record<string, unknown>) => void
  now?: () => number
}

/** Adds readings, rolls the season over when Overwatch's does, and checks the profile no more often than it should. */
export class RankService {
  private checking: Promise<RankFile> | null = null

  constructor(private readonly d: RankServiceDeps) {}

  private now(): number { return this.d.now?.() ?? Date.now() }

  state(): RankFile { return this.d.store.get() }

  setManual(reading: Omit<RankReading, 'at' | 'source'>): RankFile {
    return this.add([{ ...reading, at: this.now(), source: 'manual' }])
  }

  newSeason(): RankFile {
    const f = this.d.store.set(startSeason(this.d.store.get(), this.d.records(), this.now(), null))
    this.d.onEvent?.('rank.new_season', { manual: true })
    this.d.onChange(f, [])
    return f
  }

  /** Checks the profile when switched on and due. Concurrent calls share one request. */
  check(reason: 'start' | 'match' | 'manual'): Promise<RankFile> {
    const p = this.d.profile()
    if (!p.enabled || !p.battleTag) return Promise.resolve(this.state())
    if (this.checking) return this.checking
    if (!profileCheckDue(this.state().lastCheck?.at ?? null, this.now(), reason)) return Promise.resolve(this.state())
    const fetchRanks = this.d.fetchRanks ?? ((tag: string) => fetchProfileRanks(tag))
    this.checking = fetchRanks(p.battleTag).then((res) => {
      const at = this.now()
      let file: RankFile = { ...this.d.store.get(), lastCheck: { at, outcome: res.outcome } }
      let changes: RankChange[] = []
      if (res.outcome === 'ok') {
        if (seasonRolledOver(file, res.ranks.season)) {
          file = startSeason(file, this.d.records(), at, res.ranks.season)
          this.d.onEvent?.('rank.new_season', { season: res.ranks.season })
        } else if (file.season.number === null && res.ranks.season !== null) {
          file = { ...file, season: { ...file.season, number: res.ranks.season } }
        }
        const added = addReadings(file, profileReadings(res.ranks, p.platform, at))
        file = added.file
        changes = added.changes
      }
      this.d.onEvent?.('rank.profile_check', { reason, outcome: res.outcome, changes: changes.length, ...(res.outcome !== 'ok' && res.message ? { message: res.message } : {}) })
      const saved = this.d.store.set(file)
      this.d.onChange(saved, changes)
      return saved
    }).finally(() => { this.checking = null })
    return this.checking
  }

  private add(readings: RankReading[]): RankFile {
    const { file, changes } = addReadings(this.d.store.get(), readings)
    const saved = this.d.store.set(file)
    this.d.onChange(saved, changes)
    return saved
  }
}
