import { EMPTY_PACK, type CueId, type SoundPack } from '@shared/sounds'
import { heatOf, loudest, renderCue, repNote, tone, type SoundId } from './cues'
import { useStore } from './store'

let ctx: AudioContext | null = null
let master: AudioNode | null = null
let sleepTimer: number | null = null

/** The audio engine, awake for at least `ms`. It sleeps again after that: a running one uses CPU even in silence. */
function audio(ms: number): AudioContext {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  awakeUntil = Math.max(awakeUntil, performance.now() + ms + 500)
  if (sleepTimer !== null) clearTimeout(sleepTimer)
  sleepTimer = window.setTimeout(() => { sleepTimer = null; void ctx?.suspend() }, awakeUntil - performance.now())
  return ctx
}
let awakeUntil = 0

/** Everything goes through one limiter, so sounds that land together never clip. */
function output(c: AudioContext): AudioNode {
  if (master) return master
  const limit = c.createDynamicsCompressor()
  limit.threshold.value = -8
  limit.ratio.value = 12
  limit.attack.value = 0.002
  // The first instant of a hit slips past a limiter. Rounding it off keeps it from crackling at full volume.
  const round = c.createWaveShaper()
  round.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = (i - 512) / 512; const a = Math.abs(x) * 2; return Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.29 * Math.tanh((a - 0.7) / 0.29)) })
  const half = c.createGain()
  half.gain.value = 0.5 // the curve covers twice full scale
  limit.connect(half).connect(round).connect(c.destination)
  return (master = limit)
}

/** How loud each moment is at the usual volume. Things you hear often are quiet; the finish isn't. */
const LEVEL: Record<SoundId, number> = {
  tap: 0.035, swoosh: 0.06, start: 0.2, locked: 0.11, depth: 0.075, rep: 0.2, streak: 0.24, miss: 0.1, buildup: 0.21, done: 0.3, tally: 0.05,
  rankup: 0.3, launch: 0.2, skip: 0.12, hold: 0.2, alarm: 0.24, tilt: 0.26, snooze: 0.1, back: 0.12, chat: 0.13, impact: 0.2
}
/** The longest any of your own sounds plays. */
const MAX_SECONDS = 8
/** Two big moments at once (a set that ranks you up) are one moment: the first one keeps the stage. */
const BIG: ReadonlySet<CueId> = new Set(['done', 'rankup'])
/** A sound for changing screens would only blur the one that took you there. */
const SMALL: ReadonlySet<CueId> = new Set(['tap', 'swoosh'])
/** The alarm and the set, so they sound even when you clicked on another window. */
const IN_SET: ReadonlySet<CueId> = new Set(['alarm', 'tilt', 'start', 'locked', 'depth', 'rep', 'streak', 'miss', 'buildup', 'done', 'tally'])
/** Your own sound for a big moment gets a deep hit under it. A rep keeps its climbing notes under yours. */
const UNDER: Partial<Record<CueId, SoundId>> = { rep: 'rep', streak: 'impact', done: 'impact', rankup: 'impact', tilt: 'impact' }

let pack: SoundPack = EMPTY_PACK
interface Loaded { buffer: AudioBuffer; loud: number }
const cache = new Map<string, Promise<Loaded | null>>()
/** How often each moment has played: sounds that share one take turns. */
const turns = new Map<CueId, number>()

/** Uses these sounds from now on. Moments without one keep LevelUp's own. */
export function usePack(next: SoundPack): void {
  pack = next
  cache.clear()
  turns.clear()
}

async function own(cue: CueId, c: AudioContext, turn: number): Promise<Loaded | null> {
  const clip = pack.clips[cue]?.[turn]
  let buffer: AudioBuffer | null = null
  if (clip) {
    const bytes = Uint8Array.from(atob(clip.data), (ch) => ch.charCodeAt(0))
    // A file this PC can't decode falls back to LevelUp's own sound: never a silent moment.
    buffer = await c.decodeAudioData(bytes.buffer).catch(() => null)
  }
  return buffer && { buffer, loud: loudest(buffer.getChannelData(0), buffer.sampleRate) }
}

async function builtIn(id: SoundId, pitch: number, heat: number): Promise<Loaded> {
  const buffer = await renderCue(id, pitch, heat)
  return { buffer, loud: loudest(buffer.getChannelData(0), buffer.sampleRate) }
}

function cached<T extends Loaded | null>(key: string, make: () => Promise<T>): Promise<T> {
  let hit = cache.get(key) as Promise<T> | undefined
  if (!hit) cache.set(key, (hit = make()))
  return hit
}

/** Draws the sounds of a set before it starts, so the first rep is as quick as the last. */
export function warmSounds(target: number): void {
  if (!useStore.getState().settings.sfx.on) return
  void (async () => {
    for (let n = 1; n <= Math.min(target, 40); n++) {
      for (const clean of [0, 5]) {
        const [pitch, heat] = [repNote(n, target), heatOf(n, target, n >= 5 ? clean : 0)]
        await cached(`rep:${pitch}:${heat}`, () => builtIn('rep', pitch, heat))
      }
    }
    for (const id of ['depth', 'buildup', 'done'] as const) await cached(`${id}:${repNote(1, 2)}:0`, () => builtIn(id, repNote(1, 2), 0))
  })().catch(() => { /* sound is optional */ })
}

/** Whether this PC can really play the newest of your sounds for a moment (a file can look right and still be broken). */
export async function canPlay(cue: CueId): Promise<boolean> {
  try {
    return (await own(cue, audio(1000), (pack.clips[cue]?.length ?? 1) - 1)) !== null
  } catch {
    return false
  }
}

/** The last sounds played, newest last. For the end-to-end tests. */
export const played: Array<{ cue: CueId; own: boolean }> = []
let last: { cue: CueId; at: number } | null = null

interface PlayOptions {
  /** Which rep of how many, and how many in a row were clean: the notes climb and the layers build through the set. */
  rep?: { n: number; target: number; clean?: number }
  /** Under the voice, which says the number. */
  soft?: boolean
  /** Plays whatever the switch says: preview buttons, and a set being coached on a PC without a voice. */
  always?: boolean
}

/** Plays the sound for a moment. Returns a function that stops it early. Sound is optional: nothing here throws. */
export function play(cue: CueId, { rep, soft = false, always = false }: PlayOptions = {}): () => void {
  let stopped = false
  let halt = (): void => {}
  const stop = (): void => { stopped = true; halt() }
  const { on, volume } = useStore.getState().settings.sfx
  if (volume === 0 || (!on && !always)) return stop
  const at = performance.now()
  if (!always) {
    if (!IN_SET.has(cue) && !document.hasFocus()) return stop
    if (last && SMALL.has(cue) && !SMALL.has(last.cue) && at - last.at < 600) return stop
    if (last && BIG.has(cue) && BIG.has(last.cue) && at - last.at < 1500) return stop
    last = { cue, at }
  }
  // A streak climbs a step every five; a rep climbs through its set.
  const pitch = rep ? (cue === 'streak' ? repNote(Math.min(5, Math.floor((rep.clean ?? 5) / 5)), 11) : repNote(rep.n, rep.target)) : repNote(1, 2)
  const heat = cue === 'rep' && rep ? heatOf(rep.n, rep.target, rep.clean ?? 0) : 0
  const count = turns.get(cue) ?? 0
  turns.set(cue, count + 1)
  const turn = count % (pack.clips[cue]?.length ?? 1)
  void (async () => {
    const c = audio(MAX_SECONDS * 1000)
    const mine = await cached(`own:${cue}:${turn}`, () => own(cue, c, turn))
    const id = mine ? UNDER[cue] : cue
    const ours = id ? await cached(`${id}:${pitch}:${heat}`, () => builtIn(id, pitch, heat)) : null
    if (stopped) return
    played.push({ cue, own: mine !== null })
    if (played.length > 50) played.shift()
    // Hotter reps are a little louder too, about 3 dB from the first layer to the last.
    const loudness = (1 + heat * 0.1) * (soft ? 0.8 : 1) * (volume / 60) ** 1.5
    const halts: Array<() => void> = []
    if (mine) halts.push(start(c, mine, LEVEL[cue] * loudness))
    if (ours && id) halts.push(start(c, ours, LEVEL[id] * loudness * (mine ? 0.6 : 1)))
    halt = () => halts.forEach((h) => h())
  })().catch(() => { /* sound is optional */ })
  return stop
}

/** Starts one buffer at a loudness, fading its last moment. Returns the way to stop it early. */
function start(c: AudioContext, { buffer, loud }: Loaded, target: number): () => void {
  const src = c.createBufferSource()
  const g = c.createGain()
  const level = target / Math.max(0.01, loud)
  const t = c.currentTime
  const end = t + Math.min(MAX_SECONDS, buffer.duration)
  src.buffer = buffer
  g.gain.setValueAtTime(level, t)
  g.gain.setValueAtTime(level, Math.max(t, end - 0.05))
  g.gain.linearRampToValueAtTime(0, end)
  src.connect(g).connect(output(c))
  src.start(t)
  src.stop(end)
  return () => {
    g.gain.cancelScheduledValues(c.currentTime)
    g.gain.setTargetAtTime(0, c.currentTime, 0.03)
    src.stop(c.currentTime + 0.2)
  }
}

/**
 * The strict alarm (cv: "strict noise for when its alarm time"): a hard square-wave double beep, three times, then a
 * short gap, repeating until stopped. Returns the stop function. It has its own switch and its own loudness. `wait` leaves room for the sound that announces it.
 */
export function startAlarm(wait = 0): () => void {
  let stopped = false
  let timer: number | null = null
  const burst = (): void => {
    if (stopped) return
    try {
      const c = audio(1600)
      const out = c.createGain()
      out.gain.value = 0.22
      out.connect(c.destination)
      const t = c.currentTime + 0.02
      for (let i = 0; i < 3; i++) {
        tone(c, out, 'square', 1046.5, t + i * 0.32, 0.11, 0.9)
        tone(c, out, 'square', 1046.5, t + i * 0.32 + 0.14, 0.11, 0.9)
      }
    } catch { /* sound is optional */ }
    timer = window.setTimeout(burst, 1600)
  }
  if (wait > 0) timer = window.setTimeout(burst, wait)
  else burst()
  return () => {
    stopped = true
    if (timer !== null) clearTimeout(timer)
  }
}
