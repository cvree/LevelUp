import { exerciseById } from '@readyup/exercise'
import { moveTotal, type ActiveSession, type SessionRecord } from '@readyup/session'
import type { Settings } from '@shared/ipc'
import * as C from '../state/controller'
import type { Slot } from '../ui/kit'

/** Ready-check slots for the set under way (or just finished): the set, then the game it unlocks. */
export function slotsFor(settings: Settings, a: ActiveSession): { move: Slot; play: Slot } {
  const game = C.chosenGame(settings)
  const unit = exerciseById(a.move.exerciseId).copy.unit
  if (a.phase === 'ready') {
    const value = a.move.override ? (a.move.override.note === 'skipped' ? 'Skipped' : 'Override') : `${a.move.target} ${unit}`
    return { move: { state: 'done', value }, play: { state: 'ready', value: game ? game.name : 'Unlocked' } }
  }
  const total = Math.min(moveTotal(a.move), a.move.target)
  return {
    move: { state: 'active', value: `${total} / ${a.move.target}`, progress: total / a.move.target },
    play: { state: 'locked', value: game ? game.name : 'No game picked' }
  }
}

export function taskWord(r: SessionRecord['taskResult']): string {
  return r === 'done' ? 'you marked it done' : r === 'partly' ? 'you marked it partly done' : r === 'not_yet' ? 'not finished this time' : 'no answer'
}

const OVERRIDE_REASON: Record<string, string> = { injury: 'injury', accessibility: 'accessibility', camera: 'camera not working', other: 'other reason' }

/** Honest one-line summary of the Move part of a session. */
export function moveSummary(m: SessionRecord['move']): string {
  const unit = exerciseById(m.exerciseId).copy.unit
  if (m.override?.note === 'skipped') return `Set skipped: 0 ${unit}${m.cameraCounted ? ` · ${m.cameraCounted} camera-counted before skipping` : ''}`
  if (m.override) {
    // Saved by an older version, which still had overrides. Shown as it was, never as camera reps.
    const why = OVERRIDE_REASON[m.override.reason] ?? m.override.reason
    const self = m.override.choice === 'self_report' && m.override.selfReported !== null ? `, ${m.override.selfReported} ${unit} self-reported` : ', skipped today'
    return `Override (${why})${self}${m.cameraCounted ? ` · ${m.cameraCounted} camera-counted` : ''}`
  }
  // Hand corrections only exist in history from older versions; they never counted toward camera reps.
  const net = m.corrections.reduce((s, c) => s + c.delta, 0)
  return `${m.cameraCounted} ${unit}, camera-counted${m.corrections.length ? ` · ${net >= 0 ? '+' : ''}${net} by hand in an older version (not counted)` : ''}`
}

export function partOfDay(t: number): string {
  const d = new Date(t)
  const day = d.toLocaleDateString(undefined, { weekday: 'long' })
  const h = d.getHours()
  return `${day} ${h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'night'}`
}
