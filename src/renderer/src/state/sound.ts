/** Sounds are synthesized so no audio file ships. Off by default. */
let ctx: AudioContext | null = null

/** Major pentatonic over two octaves: any two neighbours sound right together, whatever the size of the set. */
const LADDER = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093]

/** The note for rep `n` of `target`: every set climbs the same ladder and its last rep lands on the top. */
export function repNote(n: number, target: number): number {
  const k = target <= 1 ? 1 : Math.max(0, Math.min(1, (n - 1) / (target - 1)))
  return LADDER[Math.round(k * (LADDER.length - 1))]!
}

/**
 * A short note for each counted rep, so you can keep your eyes off the screen. The set climbs a scale and the last rep
 * finishes it. Softer under the voice, which says the number.
 */
export function playRepTick(n: number, target: number, soft = false): void {
  try {
    ctx ??= new AudioContext()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.value = repNote(n, target)
    g.gain.setValueAtTime(0, now)
    g.gain.linearRampToValueAtTime(soft ? 0.07 : 0.16, now + 0.008)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28)
    osc.connect(g).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.3)
  } catch {
    /* sound is optional */
  }
}

/** A low, soft double note for a rep that didn't count: clearly not the tick, but not a buzzer. */
export function playRepMiss(): void {
  try {
    const c = audio()
    const out = c.createGain()
    out.gain.value = 0.16
    out.connect(c.destination)
    tone(c, out, 'sine', 247, c.currentTime + 0.01, 0.1, 0.8)
    tone(c, out, 'sine', 196, c.currentTime + 0.12, 0.14, 0.8)
  } catch {
    /* sound is optional */
  }
}

/** A soft three-note chord for the ready moment. */
export function playReadyChord(): void {
  try {
    ctx ??= new AudioContext()
    const now = ctx.currentTime
    const master = ctx.createGain()
    master.gain.value = 0.18
    master.connect(ctx.destination)
    ;[523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx!.createOscillator()
      const g = ctx!.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const start = now + i * 0.06
      g.gain.setValueAtTime(0, start)
      g.gain.linearRampToValueAtTime(0.5, start + 0.03)
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.9)
      osc.connect(g).connect(master)
      osc.start(start)
      osc.stop(start + 1)
    })
  } catch {
    /* sound is optional */
  }
}

function audio(): AudioContext {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function tone(c: AudioContext, out: AudioNode, type: OscillatorType, freq: number, start: number, len: number, peak: number, glideTo?: number): void {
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

/**
 * The strict alarm (cv: "strict noise for when its alarm time"): a hard square-wave double beep, three times, then a
 * short gap, repeating until stopped. Returns the stop function.
 */
export function startAlarm(): () => void {
  let stopped = false
  let timer: number | null = null
  const burst = (): void => {
    if (stopped) return
    try {
      const c = audio()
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
  burst()
  return () => {
    stopped = true
    if (timer !== null) clearTimeout(timer)
  }
}

/**
 * Set complete (cv: "extremely high dopamine"): a bass hit, a fast rising arcade arpeggio, a bright major chord and a
 * shower of sparkles, about 1.6 s.
 */
export function playFanfare(): void {
  try {
    const c = audio()
    const out = c.createGain()
    out.gain.value = 0.2
    out.connect(c.destination)
    const t = c.currentTime + 0.02
    tone(c, out, 'sine', 160, t, 0.35, 1, 45) // the hit
    const run = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568]
    run.forEach((f, i) => tone(c, out, 'square', f, t + 0.05 + i * 0.055, 0.12, 0.35))
    const chordAt = t + 0.05 + run.length * 0.055
    ;[1046.5, 1318.5, 1568, 2093].forEach((f) => {
      tone(c, out, 'sawtooth', f, chordAt, 0.9, 0.12)
      tone(c, out, 'triangle', f * 1.004, chordAt, 0.9, 0.2)
    })
    for (let i = 0; i < 10; i++) tone(c, out, 'sine', 2600 + ((i * 1733) % 2400), chordAt + 0.08 + i * 0.06, 0.09, 0.25)
  } catch {
    /* sound is optional */
  }
}
