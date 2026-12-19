import { knownGame, type GameKey } from './games'

/**
 * Set coach (pure). cv (2026-12-17): "if im playing i do not want the timer to go off during my gameplay ... after every
 * game, after every other, this thing will start beeping and make me get up and do the exercise." With no game open,
 * the work routine runs on a repeating time loop instead.
 *
 * The main process feeds ticks (which known game is running, and the match phase when the game's own local client
 * says so) and person events (match over hotkey, set done, snooze). These rules decide when the alarm rings.
 * It never rings mid-match.
 */
export interface CoachRules {
  enabled: boolean
  /** Ring after this many finished games (matches): 1 = every game, 2 = every other game. */
  everyGames: number
  /** With no game open, ring every `workMinutes`. */
  workLoop: boolean
  workMinutes: number
  /**
   * After a match ends, this many seconds to see the scoreboard before LevelUp pulls you in (cv, 2026-12-18: "a timer
   * that alt tabs you"). Not after the game closes or on the work loop: you're already out.
   */
  countdownSeconds?: number
  /** Look at the screen for the end-of-match banner in games that have no local API (Overwatch 2, Marvel Rivals). */
  matchScreen?: boolean
  /** Listen for the end-of-match sound (learned from screen-confirmed ends) in the same games. */
  matchSound?: boolean
  /** Loss = more reps: the set's size follows the result the end screen showed. */
  resultReps?: ResultReps
}

/**
 * Loss = more reps (cv, 2026-12-18): "A loss costs 15 pushups and a win costs 8. Tilt turns into gains." The end screen
 * already tells VICTORY (gold) from DEFEAT (red), so the set after a match follows it. Unknown results (the hotkey, the
 * game closing, the sound alone, VALORANT) keep your usual set.
 */
export type MatchResult = 'win' | 'loss'
export interface ResultReps { enabled: boolean; win: number; loss: number }
export const DEFAULT_RESULT_REPS: ResultReps = { enabled: true, win: 8, loss: 15 }

export const DEFAULT_COACH: Required<CoachRules> & { sounds: boolean } = { enabled: true, everyGames: 1, workLoop: true, workMinutes: 45, countdownSeconds: 10, matchScreen: true, matchSound: true, resultReps: { ...DEFAULT_RESULT_REPS }, sounds: true }

/** The end screen's banner colour as a result: gold is VICTORY, red is DEFEAT. */
export const resultOfBanner = (banner: 'gold' | 'red' | null): MatchResult | null => (banner === 'gold' ? 'win' : banner === 'red' ? 'loss' : null)

export interface CoachSet { reps: number; verdict: MatchResult | null }

/**
 * The set the coach asks for. Any loss since your last set makes it a loss set (one bad game isn't hidden by the next
 * one going well); every game won makes it a win set; anything unknown keeps your routine's reps.
 */
export function coachSet(results: ReadonlyArray<MatchResult | null>, rules: ResultReps | undefined, routineReps: number): CoachSet {
  if (!rules?.enabled || results.length === 0) return { reps: routineReps, verdict: null }
  if (results.includes('loss')) return { reps: rules.loss, verdict: 'loss' }
  if (results.every((r) => r === 'win')) return { reps: rules.win, verdict: 'win' }
  return { reps: routineReps, verdict: null }
}
export const SNOOZE_MS = 5 * 60_000
export const MAX_SNOOZES = 2

export type MatchPhase = 'menus' | 'pregame' | 'ingame'
export type DueReason = 'match' | 'game_closed' | 'work'

export interface CoachState {
  game: GameKey | null
  /** Match phase from the game's local client, or null when the game doesn't say (or no game). */
  phase: MatchPhase | null
  /** Play since the last counted game end that hasn't been counted yet (so closing the game counts it once). */
  uncounted: boolean
  /** Finished games (matches) since the last set. */
  gamesSinceSet: number
  /** What each of those games' end screens said, oldest first (null = unknown). */
  results: Array<MatchResult | null>
  /** Start of the current work loop: the last set, or when the last game closed, or app start. */
  loopFrom: number
  /** `ringsAt`: when the alarm starts (after the match-end countdown). */
  due: { reason: DueReason; since: number; ringsAt: number } | null
  snoozes: number
  snoozedUntil: number | null
  /** A ready check is under way in the app (focus or a set): never ring over it. */
  busy: boolean
}

export type CoachInput =
  | { type: 'tick'; now: number; game: GameKey | null; phase: MatchPhase | null }
  | { type: 'match_over'; now: number; result?: MatchResult | null }
  | { type: 'set_done'; now: number }
  | { type: 'snooze'; now: number }
  | { type: 'busy'; now: number; busy: boolean }
  /** "Still in a match": the match end was a false alarm, so take it back. */
  | { type: 'not_over'; now: number }

export function newCoach(now: number): CoachState {
  return { game: null, phase: null, uncounted: false, gamesSinceSet: 0, results: [], loopFrom: now, due: null, snoozes: 0, snoozedUntil: null, busy: false }
}

function finishGame(s: CoachState, now: number, rules: CoachRules, reason: DueReason, result: MatchResult | null = null): CoachState {
  const gamesSinceSet = s.gamesSinceSet + 1
  const results = [...s.results, result].slice(-6)
  const wait = reason === 'match' ? Math.max(0, rules.countdownSeconds ?? 0) * 1000 : 0
  const due = s.due ?? (gamesSinceSet >= Math.max(1, rules.everyGames) ? { reason, since: now, ringsAt: now + wait } : null)
  return { ...s, gamesSinceSet, results, due, uncounted: false }
}

export function coachStep(s: CoachState, input: CoachInput, rules: CoachRules): CoachState {
  if (!rules.enabled) return input.type === 'tick' ? { ...newCoach(input.now), game: input.game, phase: input.phase, busy: s.busy } : s
  switch (input.type) {
    case 'busy':
      return { ...s, busy: input.busy }
    case 'set_done':
      return { ...s, gamesSinceSet: 0, results: [], loopFrom: input.now, due: null, snoozes: 0, snoozedUntil: null }
    case 'not_over':
      if (!s.game) return s
      return { ...s, gamesSinceSet: Math.max(0, s.gamesSinceSet - 1), results: s.results.slice(0, -1), due: s.due?.reason === 'match' ? null : s.due, uncounted: true, snoozes: 0, snoozedUntil: null }
    case 'snooze':
      if (!s.due || s.snoozes >= MAX_SNOOZES) return s
      return { ...s, snoozes: s.snoozes + 1, snoozedUntil: input.now + SNOOZE_MS }
    case 'match_over':
      return s.game ? finishGame({ ...s, phase: s.phase === 'ingame' ? null : s.phase }, input.now, rules, 'match', input.result ?? null) : s
    case 'tick': {
      let n: CoachState = { ...s, game: input.game, phase: input.game ? input.phase : null }
      if (s.game && input.game !== s.game) {
        // The game closed. It counts as a finished game unless that play was already counted (match end or hotkey).
        n = s.uncounted ? finishGame(n, input.now, rules, 'game_closed') : n
        if (!n.due) n = { ...n, loopFrom: input.now }
      }
      // Games without match data count from the moment they open; VALORANT counts once a match is actually under way.
      if (input.game && input.game !== s.game && knownGame(input.game).matchSource !== 'riot_local') n = { ...n, uncounted: true }
      if (input.game && input.phase === 'ingame' && s.phase !== 'ingame') n = { ...n, uncounted: true }
      if (s.game && input.game === s.game && s.phase === 'ingame' && input.phase !== 'ingame' && input.phase !== null) {
        n = finishGame(n, input.now, rules, 'match')
      }
      if (!n.game && !n.due && rules.workLoop && !n.busy && input.now - n.loopFrom >= rules.workMinutes * 60_000) {
        n = { ...n, due: { reason: 'work', since: input.now, ringsAt: input.now } }
      }
      // A work-loop alarm that was still waiting when a game started waits for that game's break.
      return n
    }
  }
}

/** Whether the alarm should be sounding right now. Never mid-match, never over a ready check, not while snoozed. */
export function isRinging(s: CoachState, now: number): boolean {
  if (!s.due || s.busy || s.phase === 'ingame' || now < s.due.ringsAt) return false
  return s.snoozedUntil === null || now >= s.snoozedUntil
}

/** When the next work-loop alarm is due (epoch ms), or null when no loop is running. */
export function nextWorkAlarm(s: CoachState, rules: CoachRules): number | null {
  if (!rules.enabled || !rules.workLoop || s.game || s.due) return null
  return s.loopFrom + rules.workMinutes * 60_000
}

/** VALORANT's match phase from the decoded "private" presence JSON its local client keeps. */
export function valorantPhase(priv: unknown): MatchPhase | null {
  if (!priv || typeof priv !== 'object') return null
  const p = priv as { sessionLoopState?: unknown; matchPresenceData?: { sessionLoopState?: unknown } }
  const raw = p.matchPresenceData?.sessionLoopState ?? p.sessionLoopState
  return raw === 'MENUS' ? 'menus' : raw === 'PREGAME' ? 'pregame' : raw === 'INGAME' ? 'ingame' : null
}
