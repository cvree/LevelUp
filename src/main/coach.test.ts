import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_COACH as D, type Frame } from '@readyup/session'
import { syntheticScreen } from '@readyup/sim'
import { CoachRunner, SCREEN_BURST_FOR_MS, SCREEN_GLANCE_MS } from './coach'

const DEFAULT_COACH = { ...D, sounds: false, countdownSeconds: 0 }
const syntheticScreenFrame = (kind: 'play' | 'victory' | 'defeat'): Frame => syntheticScreen(kind, 384, 216)

describe('screen check pace', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  const runner = (frame: () => Frame, events: string[] = []): { r: CoachRunner; captures: () => number } => {
    let n = 0
    const r = new CoachRunner({
      listProcesses: async () => ['Overwatch.exe'],
      phaseFor: async () => null,
      rules: () => ({ ...DEFAULT_COACH }),
      capture: async () => { n++; return [frame()] },
      onView: () => {},
      onEvent: (type) => { events.push(type) },
      now: () => Date.now(),
      rearmMs: 0
    })
    return { r, captures: () => n }
  }

  it('glances every 2.5 s while nothing happens: four looks in ten seconds', async () => {
    const { r, captures } = runner(() => syntheticScreenFrame('play'))
    r.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(captures()).toBe(Math.floor(10_000 / SCREEN_GLANCE_MS))
    r.stop()
  })

  it('looks closely for a few seconds when the game goes quiet, then calms down again', async () => {
    const { r, captures } = runner(() => syntheticScreenFrame('play'))
    r.start()
    await vi.advanceTimersByTimeAsync(1000)
    r.soundCue('overwatch2')
    await vi.advanceTimersByTimeAsync(SCREEN_BURST_FOR_MS)
    const burst = captures()
    expect(burst).toBeGreaterThanOrEqual(12)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(captures() - burst).toBeLessThanOrEqual(5)
    r.stop()
  })

  it('a hint for another game, or with no game open, changes nothing', async () => {
    const { r, captures } = runner(() => syntheticScreenFrame('play'))
    r.start()
    await vi.advanceTimersByTimeAsync(100)
    r.soundCue('valorant')
    await vi.advanceTimersByTimeAsync(5000)
    expect(captures()).toBe(2)
    r.stop()
  })

  it('a banner on screen at a glance is confirmed within a second, not at the next glance', async () => {
    let shown = false
    const events: string[] = []
    const { r } = runner(() => syntheticScreenFrame(shown ? 'victory' : 'play'), events)
    r.start()
    await vi.advanceTimersByTimeAsync(SCREEN_GLANCE_MS + 100)
    shown = true
    // The next glance sees it; a close look 0.4 s later confirms it.
    await vi.advanceTimersByTimeAsync(SCREEN_GLANCE_MS + 1000)
    expect(events).toContain('coach.match_screen_end')
    expect(r.view().results).toEqual(['win'])
    r.stop()
  })
})
