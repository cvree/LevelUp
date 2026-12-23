import { describe, expect, it } from 'vitest'
import { DEFAULT_RESULT_REPS, LOSS_MODE_BACKSTOP, coachSet, coachStep, isRinging, loopMinutes, newCoach, nextWorkAlarm, resultOfBanner, valorantPhase, type CoachInput, type CoachRules, type CoachState } from '../src/coach'

const R: CoachRules = { enabled: true, everyGames: 1, workLoop: true, workMinutes: 45, }
const MIN = 60_000
const run = (inputs: CoachInput[], rules = R, s: CoachState = newCoach(0)): CoachState => inputs.reduce((acc, i) => coachStep(acc, i, rules), s)
const tick = (now: number, game: CoachState['game'] = null, phase: CoachState['phase'] = null): CoachInput => ({ type: 'tick', now, game, phase })

describe('set coach', () => {
  it('work loop: rings after the chosen minutes with no game open, and a set restarts the loop', () => {
    let s = run([tick(44 * MIN)])
    expect(isRinging(s, 44 * MIN)).toBe(false)
    expect(nextWorkAlarm(s, R)).toBe(45 * MIN)
    s = run([tick(45 * MIN)], R, s)
    expect(s.due?.reason).toBe('work')
    expect(isRinging(s, 45 * MIN)).toBe(true)
    s = run([{ type: 'set_done', now: 46 * MIN }, tick(47 * MIN)], R, s)
    expect(s.due).toBeNull()
    expect(nextWorkAlarm(s, R)).toBe(91 * MIN)
  })

  it('never rings over a ready check in the app', () => {
    const s = run([{ type: 'busy', now: 0, busy: true }, tick(50 * MIN)])
    expect(s.due).toBeNull()
  })

  it('Overwatch (no match data): playing pauses the loop; closing the game rings once', () => {
    let s = run([tick(10 * MIN, 'overwatch2'), tick(80 * MIN, 'overwatch2')])
    expect(s.due).toBeNull()
    s = run([tick(81 * MIN)], R, s)
    expect(s.due?.reason).toBe('game_closed')
    expect(isRinging(s, 81 * MIN)).toBe(true)
  })

  it('the match-over hotkey counts a game, and closing right after doesn\'t count it twice', () => {
    const two = { ...R, everyGames: 2 }
    let s = run([tick(0, 'overwatch2'), { type: 'match_over', now: 10 * MIN }], two)
    expect(s.gamesSinceSet).toBe(1)
    expect(s.due).toBeNull()
    s = run([tick(11 * MIN)], two, s)
    expect(s.gamesSinceSet).toBe(1)
    expect(s.due).toBeNull()
    s = run([tick(12 * MIN, 'overwatch2'), { type: 'match_over', now: 30 * MIN }], two, s)
    expect(s.due?.reason).toBe('match')
  })

  it('VALORANT: never rings mid-match; rings when the match ends; after every other game when asked', () => {
    const two = { ...R, everyGames: 2 }
    let s = run([tick(0, 'valorant', 'menus'), tick(1, 'valorant', 'pregame'), tick(2, 'valorant', 'ingame'), tick(40 * MIN, 'valorant', 'menus')], two)
    expect(s.gamesSinceSet).toBe(1)
    expect(s.due).toBeNull()
    s = run([tick(41 * MIN, 'valorant', 'ingame'), tick(80 * MIN, 'valorant', 'menus')], two, s)
    expect(s.due?.reason).toBe('match')
    expect(isRinging(s, 80 * MIN)).toBe(true)
    // Queued straight into another match: silent until that one ends too.
    s = run([tick(81 * MIN, 'valorant', 'ingame')], two, s)
    expect(isRinging(s, 81 * MIN)).toBe(false)
    s = run([tick(120 * MIN, 'valorant', 'menus')], two, s)
    expect(isRinging(s, 120 * MIN)).toBe(true)
    // Closing from the menus after a counted match doesn't add another game.
    s = run([{ type: 'set_done', now: 121 * MIN }, tick(122 * MIN)], two, s)
    expect(s.gamesSinceSet).toBe(0)
  })

  it('VALORANT opened and closed without a match isn\'t a game', () => {
    const s = run([tick(0, 'valorant', 'menus'), tick(5 * MIN)])
    expect(s.gamesSinceSet).toBe(0)
    expect(s.due).toBeNull()
  })

  it('snooze: five minutes at a time, twice at most', () => {
    let s = run([tick(45 * MIN)])
    s = run([{ type: 'snooze', now: 45 * MIN }], R, s)
    expect(isRinging(s, 47 * MIN)).toBe(false)
    expect(isRinging(s, 50 * MIN)).toBe(true)
    s = run([{ type: 'snooze', now: 50 * MIN }, { type: 'snooze', now: 55 * MIN }], R, s)
    expect(s.snoozes).toBe(2)
    expect(isRinging(s, 55 * MIN)).toBe(true)
  })

  it('a skipped set stops the alarm, and the next finished game rings again, still as a defeat set', () => {
    for (const rules of [R, { ...R, everyGames: 3 }, { ...R, ringOn: 'loss' as const }]) {
      let s = run([tick(0, 'overwatch2'), { type: 'match_over', now: 10 * MIN, result: 'win' }, { type: 'match_over', now: 20 * MIN, result: 'win' }, { type: 'match_over', now: 30 * MIN, result: 'loss' }], rules)
      expect(isRinging(s, 30 * MIN)).toBe(true)
      s = run([{ type: 'set_skipped', now: 31 * MIN }], rules, s)
      expect(isRinging(s, 32 * MIN)).toBe(false)
      s = run([{ type: 'match_over', now: 45 * MIN, result: 'win' }], rules, s)
      expect(isRinging(s, 45 * MIN)).toBe(true)
      expect(coachSet(s.results, DEFAULT_RESULT_REPS, 10).verdict).toBe('loss')
    }
  })

  it('a skipped work-loop set restarts the loop', () => {
    const s = run([tick(45 * MIN), { type: 'set_skipped', now: 46 * MIN }])
    expect(s.due).toBeNull()
    expect(nextWorkAlarm(s, R)).toBe(91 * MIN)
  })

  it('switched off: never due', () => {
    const s = run([tick(500 * MIN)], { ...R, enabled: false })
    expect(s.due).toBeNull()
  })

  it('reads VALORANT\'s session loop state, old and new presence shapes', () => {
    expect(valorantPhase({ sessionLoopState: 'INGAME' })).toBe('ingame')
    expect(valorantPhase({ matchPresenceData: { sessionLoopState: 'MENUS' } })).toBe('menus')
    expect(valorantPhase({ matchPresenceData: { sessionLoopState: 'PREGAME' } })).toBe('pregame')
    expect(valorantPhase(null)).toBeNull()
    expect(valorantPhase({ other: 1 })).toBeNull()
  })
})

describe('match-end countdown and "Still in a match"', () => {
  const CD = { ...R, countdownSeconds: 10 }
  it('after a match ends, waits the countdown before ringing; closing the game rings at once', () => {
    let s = run([tick(0, 'overwatch2'), { type: 'match_over', now: 10 * MIN }], CD)
    expect(s.due?.ringsAt).toBe(10 * MIN + 10_000)
    expect(isRinging(s, 10 * MIN + 9_999)).toBe(false)
    expect(isRinging(s, 10 * MIN + 10_000)).toBe(true)
    s = run([tick(0, 'marvel_rivals'), tick(5 * MIN)], CD)
    expect(s.due?.reason).toBe('game_closed')
    expect(isRinging(s, 5 * MIN)).toBe(true)
  })
  it('screen games count from the moment they open, like games with no match data', () => {
    const s = run([tick(0, 'overwatch2'), tick(20 * MIN)], CD)
    expect(s.due?.reason).toBe('game_closed')
  })
  it('"Still in a match" takes the end back, and the next real end or closing still counts', () => {
    let s = run([tick(0, 'overwatch2'), { type: 'match_over', now: 3 * MIN }, { type: 'not_over', now: 3 * MIN + 5000 }], CD)
    expect(s.due).toBeNull()
    expect(s.gamesSinceSet).toBe(0)
    expect(isRinging(s, 4 * MIN)).toBe(false)
    s = run([tick(20 * MIN)], CD, s)
    expect(s.due?.reason).toBe('game_closed')
    expect(s.gamesSinceSet).toBe(1)
  })
})

describe('loss = more reps', () => {
  const RR = DEFAULT_RESULT_REPS
  it('the end screen colour is the result: gold is a win, red is a loss', () => {
    expect(resultOfBanner('gold')).toBe('win')
    expect(resultOfBanner('red')).toBe('loss')
    expect(resultOfBanner(null)).toBeNull()
  })
  it('a loss costs 15, a win 8, and an unknown result keeps the usual set', () => {
    expect(coachSet(['loss'], RR, 10)).toEqual({ reps: 15, verdict: 'loss' })
    expect(coachSet(['win'], RR, 10)).toEqual({ reps: 8, verdict: 'win' })
    expect(coachSet([null], RR, 10)).toEqual({ reps: 10, verdict: null })
    expect(coachSet([], RR, 10)).toEqual({ reps: 10, verdict: null })
  })
  it('any loss since the last set makes it a loss set; only all wins make a win set', () => {
    expect(coachSet(['loss', 'win'], RR, 10).verdict).toBe('loss')
    expect(coachSet(['win', null], RR, 10).verdict).toBeNull()
    expect(coachSet(['win', 'win'], RR, 10).reps).toBe(8)
  })
  it('switched off, the result never changes the set', () => {
    expect(coachSet(['loss'], { ...RR, enabled: false }, 10)).toEqual({ reps: 10, verdict: null })
    expect(coachSet(['loss'], undefined, 12)).toEqual({ reps: 12, verdict: null })
  })
  it('the coach keeps each game\'s result until the set, and "Still in a match" takes the last one back', () => {
    const E2 = { ...R, everyGames: 2 }
    let s = run([tick(0, 'overwatch2'), { type: 'match_over', now: 5 * MIN, result: 'loss' }], E2)
    expect(s.results).toEqual(['loss'])
    expect(s.due).toBeNull()
    s = run([{ type: 'match_over', now: 15 * MIN, result: 'win' }], E2, s)
    expect(s.results).toEqual(['loss', 'win'])
    expect(s.due?.reason).toBe('match')
    expect(coachSet(s.results, RR, 10).reps).toBe(15)
    s = run([{ type: 'not_over', now: 15 * MIN + 1000 }], E2, s)
    expect(s.results).toEqual(['loss'])
    s = run([{ type: 'match_over', now: 25 * MIN }, { type: 'set_done', now: 30 * MIN }], E2, s)
    expect(s.results).toEqual([])
  })
  it('closing the game and the hotkey count as unknown results', () => {
    const s = run([tick(0, 'marvel_rivals'), tick(5 * MIN)])
    expect(s.results).toEqual([null])
  })
})

describe('after every loss', () => {
  const L: CoachRules = { ...R, ringOn: 'loss' }
  const end = (now: number, result: 'win' | 'loss' | null): CoachInput => ({ type: 'match_over', now, result })

  it('a loss rings; a win doesn\'t', () => {
    let s = run([tick(0, 'overwatch2'), end(10 * MIN, 'win')], L)
    expect(s.due).toBeNull()
    s = run([end(20 * MIN, 'loss')], L, s)
    expect(s.due?.reason).toBe('match')
    expect(s.results).toEqual(['win', 'loss'])
  })

  it(`${LOSS_MODE_BACKSTOP} games without a loss still ring once, so a win streak earns its set`, () => {
    let s = run([tick(0, 'overwatch2'), end(10 * MIN, 'win'), end(20 * MIN, null)], L)
    expect(s.due).toBeNull()
    s = run([end(30 * MIN, 'win')], L, s)
    expect(s.due?.reason).toBe('match')
  })

  it('closing the game after a lost match that was already counted doesn\'t ring twice', () => {
    let s = run([tick(0, 'overwatch2'), end(10 * MIN, 'loss')], L)
    s = run([{ type: 'set_done', now: 12 * MIN }, tick(13 * MIN)], L, s)
    expect(s.due).toBeNull()
  })
})

describe('work loop after the PC starts', () => {
  const F: CoachRules = { ...R, firstWorkMinutes: 60 }

  it('the first set comes an hour after start-up, then every 45 minutes', () => {
    // LevelUp starts with Windows, two minutes after the PC did.
    let s = newCoach(2 * MIN, 0, 60)
    expect(nextWorkAlarm(s, F)).toBe(60 * MIN)
    expect(loopMinutes(s, F)).toBe(60)
    s = run([tick(59 * MIN)], F, s)
    expect(s.due).toBeNull()
    s = run([tick(60 * MIN)], F, s)
    expect(s.due?.reason).toBe('work')
    s = run([{ type: 'set_done', now: 62 * MIN }, tick(63 * MIN)], F, s)
    expect(nextWorkAlarm(s, F)).toBe(107 * MIN)
  })

  it('opened long after start-up, the usual loop runs from now', () => {
    const s = newCoach(3 * 60 * MIN, 0, 60)
    expect(nextWorkAlarm(s, F)).toBe(3 * 60 * MIN + 45 * MIN)
  })

  it('a game played in the first hour ends the start-up loop: after it, 45 minutes', () => {
    let s = newCoach(MIN, 0, 60)
    s = run([tick(10 * MIN, 'overwatch2'), tick(30 * MIN)], F, s)
    s = run([{ type: 'set_done', now: 31 * MIN }], F, s)
    expect(nextWorkAlarm(s, F)).toBe(76 * MIN)
  })
})
