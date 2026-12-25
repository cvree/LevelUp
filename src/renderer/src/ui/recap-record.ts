import { RECAP_FPS, RECAP_SECONDS, type RecapCue } from '@readyup/session'

/**
 * Records the recap clip in real time: the canvas animation plus a soundtrack synthesized with Web Audio from the
 * cue list (no samples, no licences, nothing downloaded). MP4 (H.264/AAC) where Chromium can record it, WebM
 * otherwise; TikTok, Shorts and Reels take both. Everything stays in memory until the user saves it.
 */

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'
]

export function pickRecapMime(isSupported: (m: string) => boolean = (m) => MediaRecorder.isTypeSupported(m)): string | null {
  return MIME_CANDIDATES.find((m) => isSupported(m)) ?? null
}

/** "MP4 (H.264)", "MP4 (VP9)", "WEBM (VP8)"… for the fine print. */
export function formatLabel(mime: string): string {
  const c = /codecs="?([^",;]+)/i.exec(mime)?.[1]?.toLowerCase() ?? ''
  const codec = c.startsWith('avc') ? 'H.264' : c.startsWith('vp09') || c.startsWith('vp9') ? 'VP9' : c.startsWith('vp8') ? 'VP8' : c.startsWith('av01') || c.startsWith('av1') ? 'AV1' : ''
  return `${extensionFor(mime).toUpperCase()}${codec ? ` (${codec})` : ''}`
}

export function extensionFor(mime: string): 'mp4' | 'webm' {
  return mime.startsWith('video/mp4') ? 'mp4' : 'webm'
}

let noiseBuffer: AudioBuffer | null = null
function noise(ac: BaseAudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) return noiseBuffer
  const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate)
  const d = b.getChannelData(0)
  let seed = 1
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647
    d[i] = (seed / 2147483647) * 2 - 1
  }
  noiseBuffer = b
  return b
}

function env(ac: BaseAudioContext, out: AudioNode, at: number, peak: number, attack: number, decay: number): GainNode {
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(peak, at + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
  g.connect(out)
  return g
}

function osc(ac: BaseAudioContext, type: OscillatorType, freq: number, at: number, len: number, into: AudioNode): OscillatorNode {
  const o = ac.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, at)
  o.connect(into)
  o.start(at)
  o.stop(at + len + 0.05)
  return o
}

function burst(ac: BaseAudioContext, at: number, len: number, filter: BiquadFilterType, freq: number, into: AudioNode): BiquadFilterNode {
  const src = ac.createBufferSource()
  src.buffer = noise(ac)
  const f = ac.createBiquadFilter()
  f.type = filter
  f.frequency.setValueAtTime(freq, at)
  src.connect(f)
  f.connect(into)
  src.start(at, Math.random() * 0.5)
  src.stop(at + len + 0.05)
  return f
}

/** Crisp and short, like the rest of LevelUp's sounds. One function per cue. */
export function playCue(ac: BaseAudioContext, out: AudioNode, cue: RecapCue, at: number): void {
  switch (cue.sound) {
    case 'kick': {
      const o = osc(ac, 'sine', 150, at, 0.3, env(ac, out, at, 0.9, 0.002, 0.28))
      o.frequency.exponentialRampToValueAtTime(42, at + 0.12)
      break
    }
    case 'snare':
      burst(ac, at, 0.16, 'highpass', 1400, env(ac, out, at, 0.35, 0.002, 0.15))
      osc(ac, 'triangle', 190, at, 0.08, env(ac, out, at, 0.25, 0.002, 0.07))
      break
    case 'hat':
      burst(ac, at, 0.05, 'highpass', 7500, env(ac, out, at, 0.12, 0.001, 0.04))
      break
    case 'tick':
      osc(ac, 'square', 2200, at, 0.03, env(ac, out, at, 0.06, 0.001, 0.025))
      break
    case 'bass': {
      // Eighth notes on the bar's root, the off-beats an octave up, through a low-pass: a pumping arcade bass.
      const root = 110 * Math.pow(2, (cue.note ?? 0) / 12)
      const dur = cue.dur ?? 2
      const lp = ac.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 520
      lp.connect(out)
      for (let i = 0; i < 8; i++) {
        const t = at + (i * dur) / 8
        osc(ac, 'sawtooth', i % 2 === 0 ? root / 2 : root, t, dur / 8, env(ac, lp, t, 0.22, 0.004, dur / 8 - 0.01))
      }
      break
    }
    case 'riser': {
      const dur = cue.dur ?? 1.5
      const g = ac.createGain()
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(0.28, at + dur)
      g.gain.setValueAtTime(0.0001, at + dur + 0.01)
      g.connect(out)
      const f = burst(ac, at, dur, 'bandpass', 400, g)
      f.Q.value = 4
      f.frequency.exponentialRampToValueAtTime(6000, at + dur)
      const o = osc(ac, 'sawtooth', 180, at, dur, g)
      o.frequency.exponentialRampToValueAtTime(900, at + dur)
      break
    }
    case 'impact': {
      const o = osc(ac, 'sine', 90, at, 0.6, env(ac, out, at, 0.9, 0.003, 0.55))
      o.frequency.exponentialRampToValueAtTime(32, at + 0.4)
      burst(ac, at, 0.25, 'lowpass', 2400, env(ac, out, at, 0.5, 0.002, 0.22))
      break
    }
    case 'sparkle':
      ;[1760, 2217, 2637].forEach((f, i) => osc(ac, 'sine', f, at + i * 0.045, 0.18, env(ac, out, at + i * 0.045, 0.12, 0.003, 0.17)))
      break
    case 'spray': {
      const dur = cue.dur ?? 0.5
      const f = burst(ac, at, dur, 'bandpass', 4200, env(ac, out, at, 0.3, dur * 0.4, dur * 0.6))
      f.Q.value = 1.2
      break
    }
    case 'whoosh': {
      const f = burst(ac, at, 0.3, 'bandpass', 2600, env(ac, out, at, 0.22, 0.08, 0.2))
      f.frequency.exponentialRampToValueAtTime(300, at + 0.28)
      break
    }
  }
}

export interface RecordOptions {
  sound: boolean
  onProgress?: (seconds: number) => void
  signal?: AbortSignal
  /** How long the clip is. The weekly recap's length unless said otherwise. */
  seconds?: number
  /** Extra sounds on top of the cues: schedule them on `out`, where the clip starts at `at`. */
  extra?: (ac: AudioContext, out: AudioNode, at: number) => void
}

export interface RecordedClip { blob: Blob; mime: string }

/**
 * Plays the clip once on `canvas` while recording it. `draw(t)` paints the frame for `t` seconds. Resolves with
 * the finished file after its length in real time; rejects if recording isn't possible or the signal aborts.
 */
export async function recordRecap(canvas: HTMLCanvasElement, draw: (t: number) => void, cues: readonly RecapCue[], opts: RecordOptions): Promise<RecordedClip> {
  const mime = pickRecapMime()
  if (!mime) throw new Error('no-recorder')
  const seconds = opts.seconds ?? RECAP_SECONDS
  draw(0)
  const stream = canvas.captureStream(RECAP_FPS)
  let ac: AudioContext | null = null
  let audioStart = 0
  if (opts.sound) {
    ac = new AudioContext({ latencyHint: 'playback' })
    const dest = ac.createMediaStreamDestination()
    const comp = ac.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 4
    const master = ac.createGain()
    master.gain.value = 0.8
    comp.connect(master)
    master.connect(dest)
    for (const track of dest.stream.getAudioTracks()) stream.addTrack(track)
    await ac.resume()
    audioStart = ac.currentTime + 0.08
    for (const cue of cues) playCue(ac, comp, cue, audioStart + cue.t)
    opts.extra?.(ac, comp, audioStart)
  }

  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 160_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }
  const done = new Promise<void>((resolve) => { recorder.onstop = () => resolve() })
  recorder.start(250)
  const t0 = performance.now() + (opts.sound ? 80 : 0)

  try {
    await new Promise<void>((resolve, reject) => {
      const frame = (): void => {
        if (opts.signal?.aborted) { reject(new Error('aborted')); return }
        const t = Math.max(0, (performance.now() - t0) / 1000)
        draw(Math.min(t, seconds - 1e-3))
        opts.onProgress?.(Math.min(t, seconds))
        if (t >= seconds) resolve()
        else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
  } finally {
    if (recorder.state !== 'inactive') recorder.stop()
    await done
    for (const track of stream.getTracks()) track.stop()
    await ac?.close()
  }
  // The recorder's own type names the codecs it really used (e.g. H.264 or VP9 inside MP4).
  const used = recorder.mimeType || mime
  return { blob: new Blob(chunks, { type: used.split(';')[0] }), mime: used }
}
