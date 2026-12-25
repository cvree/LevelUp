import { CueThrottle, countCue, missCue, type ExerciseDefinition, type RepEvent } from '@readyup/exercise'
import { play } from './sound'

const throttle = new CueThrottle()
let hush: (() => void) | null = null
/** Stops the last-rep buildup: the rep landed, or you left the set. */
export function endBuildup(): void {
  hush?.()
  hush = null
}

/** An on-device voice in the app's language. Voices that need the internet are never used. */
function pickVoice(): SpeechSynthesisVoice | null {
  const local = 'speechSynthesis' in window ? speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith('en')) : []
  return local.find((v) => v.default) ?? local[0] ?? null
}

// Windows loads its voices on the first ask, so ask early: the first rep should already have one.
export function warmVoice(): void {
  pickVoice()
}

/** Says it now. Anything still being said is dropped, so the count never runs behind you. False without a voice. */
export function speak(text: string): boolean {
  const voice = pickVoice()
  if (!voice) return false
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice
  u.rate = 1.15
  speechSynthesis.speak(u)
  return true
}

/** One rep, out loud: the count, or what to change. `clean` is how many in a row were clean. Falls back to tones when this PC has no voice. */
export function callRep(e: RepEvent, total: number, target: number, def: ExerciseDefinition, on: { voice: boolean; sound: boolean }, clean = 0): void {
  const counted = e.outcome === 'counted'
  // One rep to go: tension from here, cut off by the rep that ends it. A miss starts it over.
  endBuildup()
  if (on.sound && target > 2 && target - total === 1) hush = play('buildup', { soft: on.voice })
  if (counted && on.sound) {
    // Every fifth clean rep in a row gets the bigger sound. The last rep leaves the stage to the finish.
    if (clean > 0 && clean % 5 === 0 && total < target) play('streak', { rep: { n: total, target, clean }, soft: on.voice })
    else play('rep', { rep: { n: total, target, clean }, soft: on.voice })
  }
  const cue = counted ? countCue(total, target) : missCue(e.reason, def)
  if (on.voice && cue !== null) {
    if (!counted && !throttle.allow(cue, performance.now())) return
    if (speak(cue)) return
    // Asked for the voice, but this PC has none: a sound says it, even with sound effects off.
    if (counted && !on.sound) play('rep', { rep: { n: total, target }, always: true })
  }
  if (!counted && cue !== null && (on.voice || on.sound)) play('miss', { always: true })
}
