import type { CueId } from '@shared/sounds'

/**
 * LevelUp's own sound for every moment, drawn with Web Audio: no audio file ships, so there is nothing to license.
 * Deep, soft-edged whooshes under bright arcade notes. Each is rendered once into a buffer and played from there.
 */
interface Recipe {
  seconds: number
  /** How much room it has around it, 0 to 1. Big moments sit in a bigger one. */
  room?: number
  draw(c: BaseAudioContext, out: AudioNode, pitch: number, heat: number): void
}

/** The parts nobody picks: a deep hit under your own big sounds, so a thin file still lands. */
export type SoundId = CueId | 'impact'


/** C major pentatonic: any two of these sound right together. */
const C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5, D6 = 1174.66, E6 = 1318.51, G6 = 1567.98, A6 = 1760, C7 = 2093
const LADDER = [C5, D5, E5, G5, A5, C6, D6, E6, G6, A6, C7]

/** The note for rep `n` of `target`: every set climbs the same ladder and its last rep lands on the top. */
export function repNote(n: number, target: number): number {
  const k = target <= 1 ? 1 : Math.max(0, Math.min(1, (n - 1) / (target - 1)))
  return LADDER[Math.round(k * (LADDER.length - 1))]!
}

/**
 * How hot the set is, 0 to 4. It climbs with your progress, and five clean reps in a row add one: every step puts
 * another layer on each counted rep. Only the camera's count moves it.
 */
export function heatOf(n: number, target: number, clean: number): number {
  return Math.min(4, Math.floor((3 * Math.min(n, target)) / Math.max(1, target)) + (clean >= 5 ? 1 : 0))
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

/** A bright, wide chord hit: slightly detuned saws, one set on each side. */
function stab(c: BaseAudioContext, out: AudioNode, notes: number[], start: number, len: number, peak: number): void {
  for (const side of [-1, 1]) {
    const pan = c.createStereoPanner()
    const f = c.createBiquadFilter()
    pan.pan.value = side * 0.9
    f.type = 'lowpass'
    f.frequency.setValueAtTime(7000, start)
    f.frequency.exponentialRampToValueAtTime(700, start + len)
    f.connect(pan).connect(out)
    for (const n of notes) pluck(c, f, 'sawtooth', n * (1 + side * 0.007), start, len, peak)
  }
}

const sparkle = (c: BaseAudioContext, out: AudioNode, start: number, count: number, peak: number): void => {
  for (let i = 0; i < count; i++) pluck(c, out, 'sine', LADDER[(i * 7) % LADDER.length]! * 2, start + i * 0.06, 0.25, peak * (1 - i / count / 1.5))
}

export const RECIPES: Record<SoundId, Recipe> = {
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
  // Deep enough: a small click that winds up. The rep it promises lands when you come back up.
  depth: { seconds: 0.16, room: 0.1, draw: (c, out) => { tone(c, out, 'triangle', G5 / 2, 0, 0.09, 0.6, C5); pluck(c, out, 'square', 2400, 0, 0.02, 0.2) } },
  rep: {
    seconds: 0.7,
    room: 0.22,
    draw: (c, out, pitch, heat) => {
      thump(c, out, 0, 190, 52, 0.22 + heat * 0.05, 0.9)
      whoosh(c, out, 0, 0.06, 0.004, 3000, 7000, 1.1) // the snap at the front of the hit
      pluck(c, out, 'triangle', pitch, 0, 0.42, 0.6)
      pluck(c, out, 'sine', pitch * 2, 0.004, 0.3, 0.28)
      if (heat >= 1) stab(c, out, [pitch / 2, pitch], 0, 0.34, 0.16)
      if (heat >= 2) stab(c, out, [pitch * 0.75, pitch * 1.5], 0, 0.4, 0.15)
      if (heat >= 3) { thump(c, out, 0.01, 75, 38, 0.5, 0.7); pluck(c, out, 'triangle', pitch * 2, 0.07, 0.34, 0.4) }
      if (heat >= 4) { whoosh(c, out, 0, 0.6, 0.01, 3500, 8000, 0.7); sparkle(c, out, 0.1, 5, 0.4) }
    }
  },
  streak: {
    seconds: 1.1,
    room: 0.35,
    draw: (c, out, pitch) => {
      const k = pitch / C5
      thump(c, out, 0, 200, 42, 0.6, 1)
      whoosh(c, out, 0, 0.7, 0.02, 1800, 7000, 0.45)
      ;[G5, C6, E6, G6].forEach((f, i) => { stab(c, out, [f * k], i * 0.06, 0.4, 0.1); pluck(c, out, 'triangle', f * k, i * 0.06, 0.45, 0.35) })
      sparkle(c, out, 0.26, 7, 0.3)
    }
  },
  miss: { seconds: 0.32, draw: (c, out) => { tone(c, out, 'sine', 247, 0.01, 0.1, 0.8); tone(c, out, 'sine', 196, 0.12, 0.16, 0.8) } },
  // One rep to go: a rise that doesn't resolve until the last rep cuts it off.
  buildup: {
    seconds: 3.6,
    room: 0.25,
    draw: (c, out) => {
      whoosh(c, out, 0, 3.6, 3.4, 180, 6500, 0.7)
      for (const k of [1, 1.006]) tone(c, out, 'sawtooth', (C5 / 4) * k, 0, 3.5, 0.13, C5 * k)
      for (let t = 0, i = 0; t < 3.4; t += Math.max(0.075, 0.42 * 0.87 ** i), i++) { thump(c, out, t, 150 + i * 6, 60, 0.12, 0.3 + (0.5 * t) / 3.4) }
    }
  },
  // The payoff: a breath, the drop, then a wide chord with bells pouring over it.
  done: {
    seconds: 3.2,
    room: 0.5,
    draw: (c, out) => {
      whoosh(c, out, 0, 0.5, 0.2, 200, 5200, 0.7)
      thump(c, out, 0.2, 180, 34, 1.5, 1.2)
      whoosh(c, out, 0.2, 1.3, 0.01, 2200, 8000, 0.5)
      stab(c, out, [C5 / 2, G5 / 2, C5, E5, G5], 0.2, 0.5, 0.1)
      ;[C5, E5, G5, C6, E6, G6].forEach((f, i) => pluck(c, out, 'square', f, 0.24 + i * 0.05, 0.16, 0.16))
      thump(c, out, 0.58, 130, 36, 1.4, 1)
      stab(c, out, [C5 / 2, G5 / 2, C5, E5, G5, C6], 0.58, 2.1, 0.11)
      ;[C5, G5, C6, E6].forEach((f) => pluck(c, out, 'triangle', f, 0.58, 2.2, 0.2))
      sparkle(c, out, 0.66, 18, 0.26)
    }
  },
  // Twelve quick ticks up while the SR counts, and a ding when it lands.
  tally: { seconds: 1.5, room: 0.3, draw: (c, out) => { for (let i = 0; i < 12; i++) pluck(c, out, 'triangle', LADDER[Math.min(10, i)]!, 0.36 + (i * i * 0.0048), 0.07, 0.3); pluck(c, out, 'sine', C7, 1.06, 0.4, 0.6); pluck(c, out, 'sine', G6, 1.06, 0.4, 0.4) } },
  rankup: {
    seconds: 4,
    room: 0.6,
    draw: (c, out) => {
      whoosh(c, out, 0, 1.1, 0.8, 120, 6200, 0.8)
      for (const k of [1, 1.007]) tone(c, out, 'sawtooth', (C5 / 4) * k, 0, 0.8, 0.14, C5 * k)
      thump(c, out, 0.8, 190, 30, 2.2, 1.3)
      whoosh(c, out, 0.8, 1.8, 0.01, 1800, 8000, 0.5)
      stab(c, out, [C5 / 4, C5 / 2, G5 / 2, C5, E5, G5, C6], 0.8, 2.6, 0.1)
      ;[C6, E6, G6, C7].forEach((f, i) => { pluck(c, out, 'triangle', f, 1.05 + i * 0.11, 1.1, 0.26); stab(c, out, [f / 2], 1.05 + i * 0.11, 0.5, 0.06) })
      thump(c, out, 1.49, 120, 34, 1.3, 0.9)
      sparkle(c, out, 1.5, 20, 0.22)
    }
  },
  impact: { seconds: 1.4, room: 0.35, draw: (c, out) => { thump(c, out, 0, 170, 34, 1.3, 1); whoosh(c, out, 0, 0.7, 0.01, 1200, 5000, 0.3) } },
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

/** A small bright room: noise that dies away, different on each side, which is what makes a sound feel wide. */
function roomOf(c: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = c.createBuffer(2, Math.ceil(seconds * c.sampleRate), c.sampleRate)
  for (const side of [0, 1]) {
    const d = buf.getChannelData(side)
    let s = side ? 0x1b873593 : 0x6c078965
    for (let i = 0; i < d.length; i++) {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5
      d[i] = ((s | 0) / 0x80000000) * (1 - i / d.length) ** 3
    }
  }
  return buf
}

/** Draws one of LevelUp's own sounds, in stereo. `pitch` is the note of a rep or streak, `heat` how many layers a rep has. */
export async function renderCue(cue: SoundId, pitch: number = C5, heat = 0): Promise<AudioBuffer> {
  const r = RECIPES[cue]
  const room = r.room ?? 0.12
  const tail = 0.15 + room * 1.6
  const seconds = r.seconds + tail
  const c = new OfflineAudioContext(2, Math.ceil(seconds * 44_100), 44_100)
  const bus = c.createGain()
  // Gentle saturation: hits get dense instead of just loud.
  const warm = c.createWaveShaper()
  warm.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 3.6))
  // Room for every layer at once before the curve ends: past it, hits would crackle.
  bus.gain.value = 0.36
  const air = c.createBiquadFilter()
  air.type = 'highshelf'
  air.frequency.value = 2800
  air.gain.value = 7
  const end = c.createGain()
  end.gain.setValueAtTime(1, seconds - 0.08)
  end.gain.linearRampToValueAtTime(0, seconds - 0.005)
  const low = c.createBiquadFilter()
  low.type = 'highpass'
  low.frequency.value = 280 // no echo on the bass, so hits stay tight
  const conv = c.createConvolver()
  conv.buffer = roomOf(c, tail)
  const wet = c.createGain()
  wet.gain.value = room * 5
  bus.connect(warm).connect(air).connect(end)
  air.connect(low).connect(conv).connect(wet).connect(end)
  end.connect(c.destination)
  r.draw(c, bus, pitch, heat)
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
