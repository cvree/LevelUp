import { EMPTY_PACK, type CueId, type SoundPack } from '@shared/sounds'
import { loudest, renderCue, repNote, tone } from './cues'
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
  limit.connect(c.destination)
  return (master = limit)
}

/** How loud each moment is at the usual volume. Things you hear often are quiet; the finish isn't. */
const LEVEL: Record<CueId, number> = {
  tap: 0.02, swoosh: 0.035, start: 0.11, rep: 0.09, streak: 0.12, miss: 0.07, done: 0.17, rankup: 0.17, launch: 0.11, skip: 0.07, hold: 0.12,
  alarm: 0.15, tilt: 0.16, snooze: 0.06, locked: 0.06, back: 0.07, chat: 0.08
}
/** The longest any of your own sounds plays. */
const MAX_SECONDS = 8
/** Two big moments at once (a set that ranks you up) are one moment: the first one keeps the stage. */
const BIG: ReadonlySet<CueId> = new Set(['done', 'rankup'])
/** A sound for changing screens would only blur the one that took you there. */
const SMALL: ReadonlySet<CueId> = new Set(['tap', 'swoosh'])
/** The alarm and the set, so they sound even when you clicked on another window. */
const IN_SET: ReadonlySet<CueId> = new Set(['alarm', 'tilt', 'start', 'locked', 'rep', 'streak', 'miss', 'done'])

let pack: SoundPack = EMPTY_PACK
interface Loaded { buffer: AudioBuffer; loud: number; own: boolean }
const cache = new Map<string, Promise<Loaded>>()
/** How often each moment has played: sounds that share one take turns. */
const turns = new Map<CueId, number>()

/** Uses these sounds from now on. Moments without one keep LevelUp's own. */
export function usePack(next: SoundPack): void {
  pack = next
  cache.clear()
  turns.clear()
}

async function load(cue: CueId, pitch: number, c: AudioContext, turn: number): Promise<Loaded> {
  const clip = pack.clips[cue]?.[turn]
  let buffer: AudioBuffer | null = null
  if (clip) {
    const bytes = Uint8Array.from(atob(clip.data), (ch) => ch.charCodeAt(0))
    // A file this PC can't decode falls back to LevelUp's own sound: never a silent moment.
    buffer = await c.decodeAudioData(bytes.buffer).catch(() => null)
  }
  const own = buffer !== null
  buffer ??= await renderCue(cue, pitch)
  return { buffer, loud: loudest(buffer.getChannelData(0), buffer.sampleRate), own }
}

/** Whether this PC can really play the newest of your sounds for a moment (a file can look right and still be broken). */
export async function canPlay(cue: CueId): Promise<boolean> {
  try {
    return (await load(cue, repNote(1, 2), audio(1000), (pack.clips[cue]?.length ?? 1) - 1)).own
  } catch {
    return false
  }
}

/** The last sounds played, newest last. For the end-to-end tests. */
export const played: Array<{ cue: CueId; own: boolean }> = []
let last: { cue: CueId; at: number } | null = null

interface PlayOptions {
  /** Which rep of how many: the notes climb through the set. */
  rep?: { n: number; target: number }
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
  const pitch = rep ? repNote(rep.n, rep.target) : repNote(1, 2)
  const count = turns.get(cue) ?? 0
  turns.set(cue, count + 1)
  const turn = count % (pack.clips[cue]?.length ?? 1)
  const key = `${cue}:${cue === 'rep' && !pack.clips.rep ? pitch : turn}`
  void (async () => {
    const c = audio(MAX_SECONDS * 1000)
    let ready = cache.get(key)
    if (!ready) cache.set(key, (ready = load(cue, pitch, c, turn)))
    const { buffer, loud, own } = await ready
    if (stopped) return
    played.push({ cue, own })
    if (played.length > 50) played.shift()
    const src = c.createBufferSource()
    src.buffer = buffer
    // Your own rep sound climbs too, by up to a third.
    if (own && rep) src.playbackRate.value = 1 + 0.33 * Math.min(1, rep.n / Math.max(1, rep.target))
    const g = c.createGain()
    const level = (LEVEL[cue] * (soft ? 0.5 : 1) * (volume / 60) ** 1.5) / Math.max(0.01, loud)
    const t = c.currentTime
    const end = t + Math.min(MAX_SECONDS, buffer.duration / src.playbackRate.value)
    g.gain.setValueAtTime(level, t)
    g.gain.setValueAtTime(level, Math.max(t, end - 0.05))
    g.gain.linearRampToValueAtTime(0, end)
    src.connect(g).connect(output(c))
    src.start(t)
    src.stop(end)
    halt = () => {
      g.gain.cancelScheduledValues(c.currentTime)
      g.gain.setTargetAtTime(0, c.currentTime, 0.03)
      src.stop(c.currentTime + 0.2)
    }
  })().catch(() => { /* sound is optional */ })
  return stop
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
