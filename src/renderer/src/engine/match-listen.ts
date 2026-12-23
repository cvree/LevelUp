import { PRINT_FRAMES, SOUND_HZ, bandsFromSpectrum, pickSting, quietCue, soundsLikeEnd, type GameKey, type SoundFrame, type SoundPrint } from '@readyup/session'

/** About 12 seconds of band loudness, in memory only. */
const KEEP = 12 * SOUND_HZ
/** After a match end is heard, the same sting can't be reported again for this long. */
const HEARD_COOLDOWN_MS = 15_000
/** A "the game went quiet" hint is passed on at most this often. */
const CUE_COOLDOWN_MS = 8_000

/**
 * Listens to the PC's own sound output for a game's end-of-match sting, while the set coach asks (Overwatch 2 or
 * Marvel Rivals is open). The page gets loopback audio from the main process, drops the screen track at once, and
 * keeps only 24 band-loudness numbers ten times a second for the last 12 seconds. No audio is recorded or kept.
 */
export class MatchListener {
  private game: GameKey | null = null
  private prints: SoundPrint[] = []
  private frames: SoundFrame[] = []
  private stream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private timer: number | null = null
  private heardAt = 0
  private cuedAt = 0
  private starting = false

  constructor(private readonly api: typeof window.readyup, private readonly e2e: boolean) {
    api.onCoachLearn((game) => {
      // Keep listening a moment so the whole sting is in, then keep it as a print.
      window.setTimeout(() => void this.learn(game), 1500)
    })
  }

  /** Called with the coach's view: listens while `listen` names a game, stops otherwise. */
  sync(listen: GameKey | null): void {
    if (listen === this.game) return
    this.stop()
    if (!listen) return
    this.game = listen
    void this.api.soundPrints(listen).then((p) => { if (this.game === listen) this.prints = p })
    if (!this.e2e) void this.startAudio()
  }

  /** One frame of band loudness (from the analyser, or from a test). */
  feed(frame: SoundFrame): void {
    if (!this.game) return
    this.frames.push(frame)
    if (this.frames.length > KEEP) this.frames.splice(0, this.frames.length - KEEP)
    const now = Date.now()
    // The fight's sound cut out (as at every match end, music on or off): ask the screen check to look closely.
    if (now - this.cuedAt > CUE_COOLDOWN_MS && quietCue(this.frames)) {
      this.cuedAt = now
      this.api.coachSoundCue(this.game)
    }
    if (now - this.heardAt > HEARD_COOLDOWN_MS && soundsLikeEnd(this.frames, this.prints)) {
      this.heardAt = now
      this.api.log('coach.sound_heard', {})
      void this.api.coachSoundEnd(this.game)
    }
  }

  private async learn(game: GameKey): Promise<void> {
    if (game !== this.game || this.frames.length < PRINT_FRAMES + SOUND_HZ) return
    const sting = pickSting(this.frames.slice(-8 * SOUND_HZ))
    if (sting) this.prints = await this.api.soundPrintLearn(game, sting)
  }

  private async startAudio(): Promise<void> {
    if (this.starting) return
    this.starting = true
    const game = this.game
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      stream.getVideoTracks().forEach((t) => t.stop())
      if (game !== this.game || stream.getAudioTracks().length === 0) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 2048
      analyser.smoothingTimeConstant = 0.5
      ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(analyser)
      const bins = new Float32Array(analyser.frequencyBinCount)
      this.stream = stream
      this.ctx = ctx
      this.timer = window.setInterval(() => {
        analyser.getFloatFrequencyData(bins)
        this.feed(bandsFromSpectrum(bins, ctx.sampleRate))
      }, 1000 / SOUND_HZ)
    } catch (e) {
      this.api.log('coach.listen_failed', { message: (e as Error).message })
    } finally {
      this.starting = false
    }
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    void this.ctx?.close()
    this.ctx = null
    this.frames = []
    this.prints = []
    this.game = null
  }
}
