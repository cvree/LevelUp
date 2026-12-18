import {
  MAX_SNOOZES, coachStep, isRinging, knownGame, newCoach, nextWorkAlarm, runningGame,
  type CoachInput, type CoachRules, type CoachState, type GameKey, type MatchPhase
} from '@readyup/session'
import type { CoachView } from '../shared/ipc'

/** Global hotkey for "my match just ended", registered only while a game is running. */
export const MATCH_OVER_HOTKEY = 'Control+Alt+M'

export interface CoachDeps {
  listProcesses: () => Promise<string[]>
  /** The match phase from the game's own local client, where it has one (VALORANT). */
  phaseFor: (game: GameKey) => Promise<MatchPhase | null>
  rules: () => CoachRules
  onView: (view: CoachView, startedRinging: boolean) => void
  now?: () => number
  /** Poll interval while a game runs / while none does. */
  pollMs?: { game: number; idle: number }
}

/**
 * Runs the set coach: a light poll of the process list (every 15 s, every 5 s while a game runs), plus VALORANT's
 * local presence while it's open. All decisions are in packages/session/src/coach.ts.
 */
export class CoachRunner {
  private s: CoachState
  private timer: NodeJS.Timeout | null = null
  private ringing = false
  private stopped = true

  constructor(private readonly d: CoachDeps) {
    this.s = newCoach(this.now())
  }

  private now(): number { return (this.d.now ?? Date.now)() }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    void this.tick()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  input(i: Omit<Exclude<CoachInput, { type: 'tick' }>, 'now'> & { busy?: boolean }): CoachView {
    this.s = coachStep(this.s, { ...i, now: this.now() } as CoachInput, this.d.rules())
    return this.emit()
  }

  /** Re-reads the rules (settings changed) without waiting for the next poll. */
  refresh(): CoachView {
    this.s = coachStep(this.s, { type: 'tick', now: this.now(), game: this.s.game, phase: this.s.phase }, this.d.rules())
    return this.emit()
  }

  view(): CoachView {
    const r = this.d.rules()
    const g = this.s.game ? knownGame(this.s.game) : null
    return {
      enabled: r.enabled,
      mode: !r.enabled ? 'off' : g ? 'game' : 'work',
      game: g?.name ?? null,
      phase: this.s.phase,
      matchData: g ? (g.matchSource === 'riot_local' ? 'client' : 'hotkey') : null,
      gamesSinceSet: this.s.gamesSinceSet,
      everyGames: r.everyGames,
      nextWorkAt: nextWorkAlarm(this.s, r),
      ringing: isRinging(this.s, this.now()),
      reason: this.s.due?.reason ?? null,
      snoozesLeft: Math.max(0, MAX_SNOOZES - this.s.snoozes),
      snoozedUntil: this.s.snoozedUntil
    }
  }

  private emit(): CoachView {
    const v = this.view()
    const started = v.ringing && !this.ringing
    this.ringing = v.ringing
    this.d.onView(v, started)
    return v
  }

  private async tick(): Promise<void> {
    if (this.stopped) return
    try {
      const game = runningGame(await this.d.listProcesses())?.key ?? null
      const phase = game && knownGame(game).matchSource !== 'none' ? await this.d.phaseFor(game) : null
      this.s = coachStep(this.s, { type: 'tick', now: this.now(), game, phase }, this.d.rules())
      this.emit()
    } catch {
      /* try again next poll */
    }
    if (this.stopped) return
    const p = this.d.pollMs ?? { game: 5000, idle: 15_000 }
    this.timer = setTimeout(() => void this.tick(), this.s.game ? p.game : p.idle)
  }
}
