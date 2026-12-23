import { CueThrottle, countCue, missCue, type ExerciseDefinition, type RepEvent } from '@readyup/exercise'
import { playRepMiss, playRepTick } from './sound'

const throttle = new CueThrottle()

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

/** One rep, out loud: the count, or what to change. Falls back to tones when this PC has no voice. */
export function callRep(e: RepEvent, total: number, target: number, def: ExerciseDefinition, on: { voice: boolean; sound: boolean }): void {
  const counted = e.outcome === 'counted'
  if (counted && (on.voice || on.sound)) playRepTick(total, target, on.voice)
  const cue = counted ? countCue(total, target) : missCue(e.reason, def)
  if (on.voice && cue !== null) {
    if (!counted && !throttle.allow(cue, performance.now())) return
    if (speak(cue)) return
  }
  if (!on.voice && !on.sound) return
  if (!counted && cue !== null) playRepMiss()
}
