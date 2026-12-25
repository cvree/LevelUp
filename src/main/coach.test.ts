import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_COACH as D, type Frame } from '@readyup/session'
import { syntheticScreen } from '@readyup/sim'
import { BLIND_AFTER_MS, CoachRunner, RESULT_LOOK_MS, SCREEN_BURST_FOR_MS, SCREEN_GLANCE_MS, flatFrame } from './coach'

const DEFAULT_COACH = { ...D, sounds: false, countdownSeconds: 0 }
const syntheticScreenFrame = (kind: 'play' | 'victory' | 'defeat'): Frame => syntheticScreen(kind, 384, 216)

describe('screen check pace', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  const runner = (frame: () => Frame, events: string[] = [], ringOn: 'games' | 'loss' = 'games'): { r: CoachRunner; captures: () => number } => {
    let n = 0
    const r = new CoachRunner({
      listProcesses: async () => ['Overwatch.exe'],
      phaseFor: async () => null,
      rules: () => ({ ...DEFAULT_COACH, ringOn }),
      capture: async () => { n++; return [frame()] },
      onView: () => {},
      onEvent: (type) => { events.push(type) },
      now: () => Date.now(),
      rearmMs: 0
    })
    return { r, captures: () => n }
  }

  it('glances every 2 s while nothing happens: five looks in ten seconds', async () => {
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

  it('the end sound came a moment before the word: the end screen still fills in the result', async () => {
    let shown = false
    const events: string[] = []
    const { r } = runner(() => syntheticScreenFrame(shown ? 'defeat' : 'play'), events, 'loss')
    r.start()
    await vi.advanceTimersByTimeAsync(SCREEN_GLANCE_MS + 100)
    r.soundEnd('overwatch2')
    expect(r.view().results).toEqual([null])
    // After every loss: an unknown result alone doesn't ring.
    expect(r.view().owedSince ?? r.view().ringsAt).toBeNull()
    await vi.advanceTimersByTimeAsync(1500)
    shown = true
    await vi.advanceTimersByTimeAsync(1500)
    expect(events).toContain('coach.match_screen_result')
    expect(r.view().results).toEqual(['loss'])
    expect(r.view().gamesSinceSet).toBe(1)
    expect(r.view().reason).toBe('match')
    r.stop()
  })

  it('Ctrl+Alt+M a moment before the word: the result still comes from the screen', async () => {
    let shown = false
    const { r } = runner(() => syntheticScreenFrame(shown ? 'victory' : 'play'))
    r.start()
    await vi.advanceTimersByTimeAsync(500)
    r.input({ type: 'match_over' })
    shown = true
    await vi.advanceTimersByTimeAsync(2000)
    expect(r.view().results).toEqual(['win'])
    expect(r.view().gamesSinceSet).toBe(1)
    r.stop()
  })

  it('a result word long after the hotkey is not taken as that match\'s result', async () => {
    let shown = false
    const { r } = runner(() => syntheticScreenFrame(shown ? 'defeat' : 'play'))
    r.start()
    await vi.advanceTimersByTimeAsync(500)
    r.input({ type: 'match_over' })
    await vi.advanceTimersByTimeAsync(RESULT_LOOK_MS + 1000)
    shown = true
    await vi.advanceTimersByTimeAsync(2000)
    expect(r.view().results[0]).toBeNull()
    r.stop()
  })

  it('says once when it can only see black, and again when it can see the game', async () => {
    let black = true
    const events: string[] = []
    const dark: Frame = { width: 384, height: 216, data: new Uint8Array(384 * 216 * 4), order: 'bgra' }
    const { r } = runner(() => (black ? dark : syntheticScreenFrame('play')), events)
    r.start()
    await vi.advanceTimersByTimeAsync(BLIND_AFTER_MS - 5000)
    expect(r.view().screenBlind).toBe(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(r.view().screenBlind).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(events.filter((e) => e === 'coach.screen_blind')).toHaveLength(1)
    black = false
    await vi.advanceTimersByTimeAsync(SCREEN_GLANCE_MS + 100)
    expect(r.view().screenBlind).toBe(false)
    expect(events).toContain('coach.screen_seen')
    r.stop()
  })
})

describe('flatFrame', () => {
  it('tells a black or one-colour frame from a game picture', () => {
    expect(flatFrame({ width: 384, height: 216, data: new Uint8Array(384 * 216 * 4), order: 'bgra' })).toBe(true)
    expect(flatFrame({ width: 384, height: 216, data: new Uint8Array(384 * 216 * 4).fill(90), order: 'rgba' })).toBe(true)
    expect(flatFrame(syntheticScreenFrame('play'))).toBe(false)
    expect(flatFrame(syntheticScreenFrame('defeat'))).toBe(false)
  })
})
