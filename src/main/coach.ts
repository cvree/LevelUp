import {
  DEFAULT_COACH, MAX_SNOOZES, coachStep, endWatchNoted, endWatchQuiet, endWatchSound, endWatchStep, isRinging, knownGame, loopMinutes, newCoach, newEndWatch, nextWorkAlarm, playLeftMs,
  readEndScreen, resultOfBanner, runningGame,
  type CoachInput, type CoachRules, type CoachState, type EndScreenRead, type EndWatch, type Frame, type GameKey, type MatchPhase
} from '@readyup/session'
import type { CoachView } from '../shared/ipc'

/** Screen check pace: a glance every 2.5 s, a close look every 0.4 s for 6 s after a hint. */
export const SCREEN_GLANCE_MS = 2500
export const SCREEN_BURST_MS = 400
export const SCREEN_BURST_FOR_MS = 6000

/** Global hotkey for "my match just ended", registered only while a game is running. */
export const MATCH_OVER_HOTKEY = 'Control+Alt+M'

export interface CoachDeps {
  listProcesses: () => Promise<string[]>
  /** The match phase from the game's own local client, where it has one (VALORANT). */
  phaseFor: (game: GameKey) => Promise<MatchPhase | null>
  rules: () => CoachRules
  /** Tiny thumbnails of each display, in memory only. Absent: no screen check. */
  capture?: () => Promise<Frame[]>
  onView: (view: CoachView, startedRinging: boolean, startedCountdown: boolean) => void
  onEvent?: (type: string, data: Record<string, unknown>) => void
  /** The screen saw a match end: the renderer keeps the sound around it as a print for this game. */
  onLearnSound?: (game: GameKey) => void
  now?: () => number
  /** When the PC started (epoch ms): the first work-loop set comes an hour after it. */
  bootAt?: number
  /** Poll interval while a game runs / while none does. */
  pollMs?: { game: number; idle: number; screen?: number; burst?: number }
  /** Tests shorten the two minutes before another match end can count. */
  rearmMs?: number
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
  private countdownFor: number | null = null
  private countdownTimer: NodeJS.Timeout | null = null
  private screenTimer: NodeJS.Timeout | null = null
  /** Until when the screen check looks closely (after a hint: one banner read, or the game going quiet). */
  private burstUntil = 0
  private looking = false
  private watch: EndWatch = newEndWatch()
  /** The last few reads, only for a log line when you press the hotkey and the screen check missed it. */
  private reads: EndScreenRead[] = []

  constructor(private readonly d: CoachDeps) {
    this.s = newCoach(this.now(), d.bootAt, d.rules().firstWorkMinutes)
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
    if (this.countdownTimer) clearTimeout(this.countdownTimer)
    this.timer = null
    this.countdownTimer = null
    this.syncScreen()
  }

  input(i: Omit<Exclude<CoachInput, { type: 'tick' }>, 'now'> & { busy?: boolean }): CoachView {
    const now = this.now()
    if (i.type === 'match_over') {
      if (this.screenOn()) this.d.onEvent?.('coach.match_screen_missed', { reads: this.reads.map((r) => ({ banner: r.banner, density: +r.density.toFixed(3), rows: r.bandRows, spread: +r.spread.toFixed(2), strokes: r.strokes, y: +r.y.toFixed(2), contrast: Math.round(r.contrast) })) })
      this.watch = endWatchNoted(this.watch, now)
    }
    if (i.type === 'not_over') this.watch = endWatchQuiet(this.watch, now)
    this.s = coachStep(this.s, { ...i, now } as CoachInput, this.d.rules())
    return this.emit()
  }

  /** Re-reads the rules (settings changed) without waiting for the next poll. */
  refresh(): CoachView {
    this.s = coachStep(this.s, { type: 'tick', now: this.now(), game: this.s.game, phase: this.s.phase }, this.d.rules())
    return this.emit()
  }

  /** The renderer heard a trusted end-of-match sound for the game that's open. */
  soundEnd(game: GameKey): CoachView {
    const now = this.now()
    if (this.s.game !== game || !this.listening()) return this.view()
    const r = endWatchSound(this.watch, now, this.d.rearmMs)
    this.watch = r.s
    if (!r.ended) return this.view()
    this.d.onEvent?.('coach.match_sound_end', {})
    this.s = coachStep(this.s, { type: 'match_over', now }, this.d.rules())
    return this.emit()
  }

  private listening(): boolean {
    const r = this.d.rules()
    return !this.stopped && r.enabled && r.matchSound !== false && !!this.s.game && knownGame(this.s.game).matchSource === 'screen'
  }

  view(): CoachView {
    const r = this.d.rules()
    const g = this.s.game ? knownGame(this.s.game) : null
    const playLeft = playLeftMs(this.s, r)
    return {
      enabled: r.enabled,
      mode: !r.enabled ? 'off' : g ? 'game' : 'work',
      game: g?.name ?? null,
      phase: this.s.phase,
      matchData: g ? (g.matchSource === 'riot_local' ? 'client' : g.matchSource === 'screen' && r.matchScreen !== false && this.d.capture ? 'screen' : 'hotkey') : null,
      gamesSinceSet: this.s.gamesSinceSet,
      results: [...this.s.results],
      everyGames: r.everyGames,
      ringOn: r.ringOn ?? 'games',
      playMinutes: r.playMinutes ?? DEFAULT_COACH.playMinutes,
      playLeft: playLeft === null ? null : Math.ceil(playLeft / 60_000),
      loopMinutes: loopMinutes(this.s, r),
      nextWorkAt: nextWorkAlarm(this.s, r),
      ringing: isRinging(this.s, this.now()),
      reason: this.s.due?.reason ?? null,
      listen: this.listening() ? this.s.game : null,
      owedSince: this.s.due && this.s.due.ringsAt <= this.now() ? this.s.due.ringsAt : null,
      ringsAt: this.s.due && this.s.due.ringsAt > this.now() ? this.s.due.ringsAt : null,
      snoozesLeft: Math.max(0, MAX_SNOOZES - this.s.snoozes),
      snoozedUntil: this.s.snoozedUntil
    }
  }

  private emit(): CoachView {
    const v = this.view()
    const started = v.ringing && !this.ringing
    this.ringing = v.ringing
    // The match-end countdown: say so once, and wake exactly when it ends.
    const due = this.s.due
    const counting = v.ringsAt !== null && due !== null
    const startedCountdown = counting && this.countdownFor !== due.since
    if (startedCountdown) {
      this.countdownFor = due.since
      if (this.countdownTimer) clearTimeout(this.countdownTimer)
      this.countdownTimer = setTimeout(() => { this.countdownTimer = null; if (!this.stopped) this.refresh() }, Math.max(0, due.ringsAt - this.now()) + 20)
    }
    if (!due) this.countdownFor = null
    this.syncScreen()
    this.d.onView(v, started, startedCountdown)
    return v
  }

  private screenOn(): boolean {
    const r = this.d.rules()
    return !this.stopped && !!this.d.capture && r.enabled && r.matchScreen !== false && !!this.s.game && knownGame(this.s.game).matchSource === 'screen'
  }

  /** The screen check runs only while Overwatch 2 or Marvel Rivals is open (and it's switched on). */
  private syncScreen(): void {
    const want = this.screenOn()
    if (want && !this.screenTimer) {
      // The game just opened (or the check was switched on): no match can be over yet.
      this.watch = endWatchNoted(this.watch, this.now())
      this.scheduleLook()
    }
    if (!want && this.screenTimer) {
      clearTimeout(this.screenTimer)
      this.screenTimer = null
      this.reads = []
      this.burstUntil = 0
    }
  }

  /**
   * Light by default, close when it matters (cv, 2026-12-23: "only checking the screen when the audio prompts it"). The
   * screen is glanced at every 2.5 s, which still catches the result word (it stays up about 3.5 s). A banner-coloured
   * read, or the game's sound cutting out the way it does when a match ends, switches to a look every 0.4 s for 6 s to
   * confirm. Without audio (muted, another output) the glance alone still finds the end.
   */
  private scheduleLook(): void {
    const p = this.d.pollMs
    const ms = this.now() < this.burstUntil ? (p?.burst ?? p?.screen ?? SCREEN_BURST_MS) : (p?.screen ?? SCREEN_GLANCE_MS)
    this.screenTimer = setTimeout(() => {
      void this.look().finally(() => { if (this.screenTimer) this.scheduleLook() })
    }, ms)
  }

  /** The renderer heard the game go quiet: look closely for a few seconds. Never ends a match by itself. */
  soundCue(game: GameKey): void {
    if (this.s.game !== game || !this.screenOn()) return
    const first = this.now() >= this.burstUntil
    this.burstUntil = this.now() + SCREEN_BURST_FOR_MS
    if (first) {
      this.d.onEvent?.('coach.sound_cue', {})
      // Look now rather than at the end of the current glance.
      if (this.screenTimer) clearTimeout(this.screenTimer)
      this.scheduleLook()
    }
  }

  private async look(): Promise<void> {
    if (this.looking || !this.d.capture) return
    this.looking = true
    try {
      const frames = await this.d.capture()
      if (!this.screenOn()) return
      const reads = frames.map(readEndScreen)
      const read = reads.find((r) => r.banner) ?? reads[0] ?? { banner: null, density: 0, bandRows: 0, spread: 0, strokes: 0, y: 0, contrast: 0 }
      this.reads = [...this.reads.slice(-5), read]
      if (read.banner) this.burstUntil = Math.max(this.burstUntil, this.now() + SCREEN_BURST_FOR_MS)
      const r = endWatchStep(this.watch, read.banner, this.now(), this.d.rearmMs, read.banner ? read.y : undefined)
      this.watch = r.s
      if (r.ended) {
        this.d.onEvent?.('coach.match_screen_end', { banner: r.banner, density: +read.density.toFixed(3), strokes: read.strokes, y: +read.y.toFixed(2) })
        if (this.s.game && this.listening()) this.d.onLearnSound?.(this.s.game)
        this.s = coachStep(this.s, { type: 'match_over', now: this.now(), result: resultOfBanner(r.banner) }, this.d.rules())
        this.emit()
      }
    } catch {
      /* no capture this time: try again next look */
    } finally {
      this.looking = false
    }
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
