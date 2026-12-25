import { describe, expect, it } from 'vitest'
import {
  clipsToKeep, cutHighlights, duePeriods, highlightCues, highlightHits, highlightStory, periodAt, pickClips, type HighlightClip, type SessionRecord
} from '@readyup/session'

const DAY = 86_400_000
const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h).getTime()
let seq = 0
const clip = (t: number, o: Partial<HighlightClip> = {}): HighlightClip => ({
  id: String(t + seq++), at: t, sessionId: `s${t}`, exerciseId: 'push_up', reps: 10, result: null, flawless: false, hits: [1, 2.6, 4.2], seconds: 5, focus: { x: 0.5, y: 0.5 }, ...o
})
const rec = (t: number, reps: number, result?: 'win' | 'loss'): SessionRecord => ({
  id: `r${t}`, startedAt: t - 60_000, completedAt: t, status: 'ready', routine: { focusMinutes: 25, exerciseId: 'push_up', reps, gameId: null }, task: '',
  focus: { measuredMs: 0, targetMs: 0, pauseCount: 0, endedEarly: false }, taskResult: null,
  move: { exerciseId: 'push_up', target: reps, cameraCounted: reps, corrections: [], override: null, completedAt: t },
  launches: [], matches: result ? [{ at: t, result }] : []
})

describe('weeks and months', () => {
  it('a week runs Monday to Sunday, and knows its month', () => {
    const w = periodAt('week', at(2026, 12, 27, 23)) // a Sunday
    expect(w.key).toBe('week-2026-12-21')
    expect(new Date(w.end)).toEqual(new Date(2026, 11, 28))
    expect(periodAt('week', w.end).key).toBe('week-2026-12-28')
    expect(periodAt('month', at(2026, 12, 31, 23)).end).toBe(new Date(2027, 0, 1).getTime())
  })

  it('a video is due once its week or month is over, once, and only with footage', () => {
    const clips = [clip(at(2026, 12, 22)), clip(at(2026, 12, 30))]
    expect(duePeriods(clips, [], at(2026, 12, 27))).toEqual([])
    expect(duePeriods(clips, [], at(2026, 12, 28)).map((p) => p.key)).toEqual(['week-2026-12-21'])
    expect(duePeriods(clips, ['week-2026-12-21'], at(2027, 1, 5)).map((p) => p.key)).toEqual(['month-2026-12', 'week-2026-12-28'])
    expect(duePeriods([], [], at(2027, 1, 5))).toEqual([])
  })
})

describe('picking clips', () => {
  it('spreads over days first, prefers paid losses and flawless sets, and keeps the order they happened', () => {
    const mon = [0, 1, 2, 3].map((h) => clip(at(2026, 12, 21, 10 + h), { flawless: h === 2 }))
    const tue = clip(at(2026, 12, 22))
    const picked = pickClips([tue, ...mon], 3)
    expect(picked).toHaveLength(3)
    expect(picked).toContain(tue)
    expect(picked).toContain(mon[2])
    expect(picked.map((c) => c.at)).toEqual([...picked.map((c) => c.at)].sort((a, b) => a - b))
  })

  it('footage goes as soon as no video needs it: four a week wait for the month, stale clips never pile up', () => {
    const week = Array.from({ length: 9 }, (_, i) => clip(at(2026, 12, 7 + (i % 7), 9 + i)))
    expect(clipsToKeep(week, [], at(2026, 12, 14))).toHaveLength(9)
    expect(clipsToKeep(week, ['week-2026-12-07'], at(2026, 12, 14))).toHaveLength(4)
    expect(clipsToKeep(week, ['week-2026-12-07', 'month-2026-12'], at(2027, 1, 2))).toEqual([])
    expect(clipsToKeep(week, [], at(2026, 12, 14) + 60 * DAY)).toEqual([])
  })
})

describe('the cut', () => {
  const clips = Array.from({ length: 8 }, (_, i) => clip(at(2026, 12, 21 + (i % 7), 9 + i)))

  it('lands every finishing rep on a beat, with the clip playing its run-up', () => {
    for (const set of [clips, clips.slice(0, 1), [clip(at(2026, 12, 21), { hits: [0.3] }), clip(at(2026, 12, 22), { hits: [1.2] })]]) {
      const cut = cutHighlights(set)
      let end = 2
      for (const s of cut.shots) {
        expect(s.start).toBe(end)
        expect((s.hitAt * 2) % 1).toBe(0)
        expect(s.hitAt - s.start).toBeCloseTo(s.clip.hits.at(-1)! - s.from)
        end = s.end
      }
      expect(cut.at.growth).toBe(end)
      expect(highlightCues(cut).every((c) => c.t < cut.seconds)).toBe(true)
      expect(highlightHits(cut).slice(1, 1 + set.length)).toEqual(cut.shots.map((s) => s.hitAt))
    }
  })

  it('stays short: a full week is under 30 s, one set still makes a video', () => {
    expect(cutHighlights(clips).seconds).toBeLessThan(30)
    expect(cutHighlights(clips.slice(0, 1)).seconds).toBeGreaterThan(8)
    expect(cutHighlights(clips).shots.at(-1)!.after).toBe(80)
  })
})

describe('the story', () => {
  const w = periodAt('week', at(2026, 12, 23))
  it('counts only this week, and only what the camera counted', () => {
    const s = highlightStory([rec(at(2026, 12, 1), 40), rec(at(2026, 12, 21), 10, 'loss'), rec(at(2026, 12, 23), 12), rec(at(2026, 12, 29), 99)], w, at(2027, 1, 3), 30)
    expect(s).toMatchObject({ title: 'Week 52', range: 'Dec 21 – Dec 27', reps: 22, sets: 2 })
    expect(s.stats).toContainEqual({ value: '1', label: 'Loss paid off' })
    expect(s.caption).toContain('22 camera-counted reps')
  })

  it('names the arc in letters the spray font has, and a month by its name', () => {
    expect(highlightStory([rec(at(2026, 12, 21), 10)], w, at(2026, 12, 28), 30).tag).toBe('DAY ONE')
    const daily = [rec(at(2026, 12, 20), 30), ...Array.from({ length: 7 }, (_, i) => rec(at(2026, 12, 21 + i), 30))]
    expect(highlightStory(daily, w, at(2026, 12, 28), 30)).toMatchObject({ tag: 'PERFECT WEEK', line: 'Quota hit all 7 days.' })
    expect(highlightStory(daily, periodAt('month', at(2026, 12, 21)), at(2026, 12, 28), 30)).toMatchObject({ title: 'December', range: 'Dec 1 – Dec 28' })
  })
})
