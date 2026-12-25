import type { CueId } from '@shared/sounds'

/**
 * LevelUp's own sound for every moment, drawn with Web Audio: no audio file ships, so there is nothing to license.
 * Deep, soft-edged whooshes under bright arcade notes. Each is rendered once into a buffer and played from there.
 */
interface Recipe {
  seconds: number
  draw(c: BaseAudioContext, out: AudioNode, pitch: number): void
}

/** C major pentatonic: any two of these sound right together. */
const C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5, D6 = 1174.66, E6 = 1318.51, G6 = 1567.98, A6 = 1760, C7 = 2093
const LADDER = [C5, D5, E5, G5, A5, C6, D6, E6, G6, A6, C7]

/** The note for rep `n` of `target`: every set climbs the same ladder and its last rep lands on the top. */
export function repNote(n: number, target: number): number {
  const k = target <= 1 ? 1 : Math.max(0, Math.min(1, (n - 1) / (target - 1)))
  return LADDER[Math.round(k * (LADDER.length - 1))]!
}

export function tone(c: BaseAudioContext, out: AudioNode, type: OscillatorType, freq: number, start: number, len: number, peak: number, glideTo?: number): void {
  const osc = c.createOscillator()
  const g = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + len)
  g.gain.setValueAtTime(0, start)
  g.gain.linearRampToValueAtTime(peak, start + 0.006)
  g.gain.setValueAtTime(peak, start + len * 0.7)
  g.gain.exponentialRampToValueAtTime(0.0008, start + len)
  osc.connect(g).connect(out)
  osc.start(start)
  osc.stop(start + len + 0.02)
}

/** A struck note: instant attack, long natural fade. */
function pluck(c: BaseAudioContext, out: AudioNode, type: OscillatorType, freq: number, start: number, len: number, peak: number): void {
  const osc = c.createOscillator()
  const g = c.createGain()
  osc.type = type
  osc.frequency.value = freq
  g.gain.setValueAtTime(0, start)
  g.gain.linearRampToValueAtTime(peak, start + 0.004)
  g.gain.exponentialRampToValueAtTime(0.0008, start + len)
  osc.connect(g).connect(out)
  osc.start(start)
  osc.stop(start + len + 0.02)
}

function noise(c: BaseAudioContext, seconds: number): AudioBufferSourceNode {
  const buf = c.createBuffer(1, Math.ceil(seconds * c.sampleRate), c.sampleRate)
  const d = buf.getChannelData(0)
  // A fixed seed, so a sound is the same every time it is drawn.
  let s = 0x2545f491
  for (let i = 0; i < d.length; i++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5
    d[i] = (s | 0) / 0x80000000
  }
  const src = c.createBufferSource()
  src.buffer = buf
  return src
}

/** Air rushing past: filtered noise that opens up to `high` at `peakAt` and closes again, with a sub under it. */
function whoosh(c: BaseAudioContext, out: AudioNode, start: number, len: number, peakAt: number, low: number, high: number, peak: number, sub = 0): void {
  const src = noise(c, len)
  const f = c.createBiquadFilter()
  const g = c.createGain()
  f.type = 'bandpass'
  f.Q.value = 0.9
  f.frequency.setValueAtTime(low, start)
  f.frequency.exponentialRampToValueAtTime(high, start + peakAt)
  f.frequency.exponentialRampToValueAtTime(low, start + len)
  g.gain.setValueAtTime(0.0008, start)
  g.gain.exponentialRampToValueAtTime(peak, start + peakAt)
  g.gain.exponentialRampToValueAtTime(0.0008, start + len)
  src.connect(f).connect(g).connect(out)
  src.start(start)
  if (sub > 0) thump(c, out, start + peakAt * 0.8, 95, 42, len - peakAt * 0.8, sub)
}

/** A deep hit that drops as it fades. */
function thump(c: BaseAudioContext, out: AudioNode, start: number, from: number, to: number, len: number, peak: number): void {
  const osc = c.createOscillator()
  const g = c.createGain()
  osc.frequency.setValueAtTime(from, start)
  osc.frequency.exponentialRampToValueAtTime(to, start + len * 0.5)
  g.gain.setValueAtTime(0, start)
  g.gain.linearRampToValueAtTime(peak, start + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0008, start + len)
  osc.connect(g).connect(out)
  osc.start(start)
  osc.stop(start + len + 0.02)
}

const sparkle = (c: BaseAudioContext, out: AudioNode, start: number, count: number, peak: number): void => {
  for (let i = 0; i < count; i++) pluck(c, out, 'sine', LADDER[(i * 7) % LADDER.length]! * 2, start + i * 0.06, 0.25, peak * (1 - i / count / 1.5))
}

export const RECIPES: Record<CueId, Recipe> = {
  tap: { seconds: 0.09, draw: (c, out) => { pluck(c, out, 'triangle', 1900, 0, 0.05, 0.6); thump(c, out, 0, 320, 140, 0.07, 0.6) } },
  swoosh: { seconds: 0.4, draw: (c, out) => whoosh(c, out, 0, 0.38, 0.12, 260, 1500, 0.9, 0.25) },
  start: {
    seconds: 1.3,
    draw: (c, out) => {
      whoosh(c, out, 0, 0.9, 0.42, 140, 2600, 0.9)
      thump(c, out, 0.42, 130, 44, 0.85, 1)
      ;[C5, G5, C6].forEach((f, i) => pluck(c, out, 'triangle', f, 0.42 + i * 0.07, 0.6, 0.4))
    }
  },
  rep: {
    seconds: 0.4,
    draw: (c, out, pitch) => {
      thump(c, out, 0, 170, 60, 0.16, 0.7)
      pluck(c, out, 'triangle', pitch, 0, 0.36, 0.8)
      pluck(c, out, 'sine', pitch * 2, 0.004, 0.18, 0.3)
    }
  },
  streak: {
    seconds: 0.8,
    draw: (c, out) => {
      thump(c, out, 0, 190, 55, 0.3, 0.9)
      ;[G5, C6, E6, G6].forEach((f, i) => pluck(c, out, 'square', f, i * 0.05, 0.3, 0.22))
      sparkle(c, out, 0.2, 5, 0.3)
    }
  },
  miss: { seconds: 0.32, draw: (c, out) => { tone(c, out, 'sine', 247, 0.01, 0.1, 0.8); tone(c, out, 'sine', 196, 0.12, 0.16, 0.8) } },
  done: {
    seconds: 2.4,
    draw: (c, out) => {
      whoosh(c, out, 0, 0.5, 0.2, 200, 3200, 0.6)
      thump(c, out, 0.2, 160, 42, 0.9, 1)
      ;[C5, E5, G5, C6, E6, G6].forEach((f, i) => tone(c, out, 'square', f, 0.2 + i * 0.055, 0.12, 0.2))
      thump(c, out, 0.53, 120, 40, 1.2, 0.9)
      ;[C5, G5, C6, E6, G6].forEach((f) => { pluck(c, out, 'sawtooth', f, 0.53, 1.5, 0.09); pluck(c, out, 'triangle', f * 1.004, 0.53, 1.8, 0.2) })
      sparkle(c, out, 0.65, 12, 0.24)
    }
  },
  rankup: {
    seconds: 3,
    draw: (c, out) => {
      whoosh(c, out, 0, 1.1, 0.8, 120, 4200, 0.8)
      tone(c, out, 'sawtooth', C5 / 4, 0, 0.8, 0.14, C5)
      thump(c, out, 0.8, 150, 36, 1.6, 1)
      ;[C5 / 2, G5 / 2, C5, E5, G5, C6].forEach((f) => { pluck(c, out, 'sawtooth', f, 0.8, 1.9, 0.09); pluck(c, out, 'triangle', f * 1.003, 0.8, 2.1, 0.17) })
      ;[C6, E6, G6, C7].forEach((f, i) => pluck(c, out, 'triangle', f, 1.05 + i * 0.1, 0.9, 0.24))
      sparkle(c, out, 1.4, 10, 0.2)
    }
  },
  launch: { seconds: 1.8, draw: (c, out) => { whoosh(c, out, 0, 1.7, 0.75, 90, 1900, 0.9, 0.9); tone(c, out, 'triangle', C5 / 2, 0, 0.75, 0.2, C6) } },
  skip: { seconds: 0.9, draw: (c, out) => { tone(c, out, 'triangle', G5 / 2, 0, 0.75, 0.6, 70); whoosh(c, out, 0, 0.8, 0.08, 120, 700, 0.4) } },
  // Distant thunder that rolls in: the beeps come after it.
  alarm: { seconds: 1.7, draw: (c, out) => { whoosh(c, out, 0, 1.6, 0.35, 60, 420, 0.9); thump(c, out, 0.3, 110, 34, 1.3, 1); thump(c, out, 0.62, 80, 32, 1, 0.6) } },
  // A loss: the same hit, falling.
  tilt: { seconds: 1.5, draw: (c, out) => { whoosh(c, out, 0, 1.4, 0.05, 90, 1300, 0.7); thump(c, out, 0, 150, 30, 1.4, 1); tone(c, out, 'sawtooth', G5 / 4, 0.08, 1.1, 0.12, 49) } },
  snooze: { seconds: 0.75, draw: (c, out) => [E5, C5, G5 / 2].forEach((f, i) => pluck(c, out, 'sine', f, i * 0.13, 0.42, 0.6)) },
  locked: { seconds: 0.5, draw: (c, out) => { tone(c, out, 'sine', G5, 0, 0.07, 0.5); tone(c, out, 'sine', D6, 0.09, 0.07, 0.5); pluck(c, out, 'triangle', G6, 0.18, 0.28, 0.6) } },
  back: { seconds: 1.3, draw: (c, out) => { pluck(c, out, 'sine', E6, 0, 0.9, 0.6); pluck(c, out, 'sine', C6, 0.28, 0.95, 0.6) } },
  chat: { seconds: 0.55, draw: (c, out) => { tone(c, out, 'square', A5, 0, 0.05, 0.25); tone(c, out, 'square', D6, 0.07, 0.05, 0.25); pluck(c, out, 'square', A6, 0.14, 0.36, 0.25) } },
  hold: {
    seconds: 3.3,
    // A heartbeat that speeds up a little: letting go is always an option.
    draw: (c, out) => [0, 0.85, 1.6, 2.25, 2.8].forEach((t, i) => { thump(c, out, t, 88, 46, 0.22, 0.7 + i * 0.07); thump(c, out, t + 0.19, 74, 40, 0.26, 0.5 + i * 0.07) })
  }
}

/** Draws one of LevelUp's own sounds. `pitch` is the note of a rep and changes nothing else. */
export async function renderCue(cue: CueId, pitch: number = C5): Promise<AudioBuffer> {
  const r = RECIPES[cue]
  const c = new OfflineAudioContext(1, Math.ceil(r.seconds * 44_100), 44_100)
  r.draw(c, c.destination, pitch)
  return c.startRendering()
}

/** Loudness of the loudest tenth of a second. Every sound is set by it, so a hot file from anywhere can't blast you. */
export function loudest(samples: Float32Array, rate: number): number {
  const n = Math.max(1, Math.round(rate / 10))
  let best = 0
  for (let i = 0; i < samples.length; i += n) {
    let sum = 0
    const end = Math.min(samples.length, i + n)
    for (let j = i; j < end; j++) sum += samples[j]! ** 2
    best = Math.max(best, Math.sqrt(sum / n))
  }
  return best
}
