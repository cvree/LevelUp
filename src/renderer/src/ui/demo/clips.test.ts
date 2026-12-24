import { describe, expect, it } from 'vitest'
import { EXERCISE_LIST } from '@readyup/exercise'
import { MAX_CLIP_SECONDS, MIN_CLIP_SECONDS, MOVE_MS, beatAt, clipFor, moveFrames, ringsAfter, stillOf, type ClipId, type DemoChoices, type WhenRule } from './clips'

const when = (over: Partial<WhenRule> = {}): WhenRule => ({ ringOn: 'games', everyGames: 1, playMinutes: 45, ...over })
const WHENS = [when(), when({ everyGames: 2 }), when({ everyGames: 3 }), when({ ringOn: 'loss' }), when({ ringOn: 'time' })]
const IDS: ClipId[] = ['loop', 'move', 'game', 'when', 'hidden', 'camera']

describe('first-run demos', () => {
  it('every demo runs 2 to 8 seconds, with beats in order that each stay up long enough to read', () => {
    for (const id of IDS) for (const w of WHENS) {
      const choices: DemoChoices = { exerciseId: 'push_up', game: 'Overwatch 2', when: w }
      const clip = clipFor(id, choices)
      expect(clip.seconds).toBeGreaterThanOrEqual(MIN_CLIP_SECONDS)
      expect(clip.seconds).toBeLessThanOrEqual(MAX_CLIP_SECONDS)
      expect(clip.beats[0]!.at).toBe(0)
      clip.beats.forEach((b, i) => {
        const end = clip.beats[i + 1]?.at ?? clip.seconds
        expect(end - b.at, `${id} beat ${i}`).toBeGreaterThanOrEqual(0.5)
        expect(beatAt(clip, stillOf(clip, i))).toBe(i)
      })
    }
  })

  it('names the game and the minutes you picked', () => {
    const labels = (id: ClipId, c: Partial<DemoChoices>): string => clipFor(id, { exerciseId: 'squat', game: null, when: when(), ...c }).beats.map((b) => b.label).join('|')
    expect(labels('game', { game: 'Marvel Rivals' })).toContain('You open Marvel Rivals')
    expect(labels('game', {})).toContain('You open your game')
    expect(labels('when', { when: when({ ringOn: 'time', playMinutes: 30 }) })).toContain('30 minutes of play')
  })

  it('rings after the same matches the coach would', () => {
    const at = (w: WhenRule): number[] => ringsAfter(w).flatMap((r, i) => (r ? [i + 1] : []))
    expect(at(when())).toEqual([1, 2, 3, 4, 5, 6])
    expect(at(when({ everyGames: 2 }))).toEqual([2, 4, 6])
    expect(at(when({ everyGames: 3 }))).toEqual([3, 6])
    expect(at(when({ ringOn: 'loss' }))).toEqual([2, 5])
  })

  it.each(EXERCISE_LIST.map((e) => e.id))('%s: the real counter counts the two full reps and turns the half one down', (id) => {
    const frames = moveFrames(id)
    expect(frames.at(-1)!.view.frame.t).toBeLessThanOrEqual(MOVE_MS)
    expect(frames.at(-1)!.view.frame.t).toBeGreaterThan(MOVE_MS - 100)
    const events = frames.flatMap((f) => f.view.snap.events)
    expect(events.map((e) => e.reason)).toEqual(['counted', 'counted', 'not_deep_enough'])
    // The captions land with what the picture shows.
    const beats = clipFor('move', { exerciseId: id, game: null, when: when() }).beats
    expect(frames.find((f) => f.count === 1)!.view.frame.t / 1000).toBeGreaterThan(beats[1]!.at)
    expect(frames.find((f) => f.count === 2)!.view.frame.t / 1000).toBeLessThan(beats[2]!.at)
    expect(frames.at(-1)!.count).toBe(2)
    expect(frames.at(-1)!.last!.event.message.length).toBeGreaterThan(5)
  })
})
