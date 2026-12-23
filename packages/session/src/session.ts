import { finishTimer, recoverTimer, startTimer } from './timer'
import type { ActiveSession, MatchRecord, MoveOverride, MoveRecord, Routine, SessionRecord, TaskResult } from './schemas'

export function newSession(routine: Routine, task: string, now: number, id: string): ActiveSession {
  return {
    version: 1,
    id,
    createdAt: now,
    savedAt: now,
    routine,
    task: task.trim().slice(0, 200),
    phase: 'focus',
    focus: startTimer(routine.focusMinutes * 60_000, now),
    taskResult: null,
    move: { exerciseId: routine.exerciseId, target: routine.reps, cameraCounted: 0, corrections: [], override: null, completedAt: null },
    readyAt: null
  }
}

/**
 * Reps toward the set: the camera's count, and nothing else. cv (2026-12-21): "remove any ability to
 * override ... self input not allowed." Hand corrections from older versions stay in history, shown
 * apart, and no longer add anything.
 */
export function moveTotal(m: MoveRecord): number {
  return m.cameraCounted
}

/** A set is done when the camera has counted the target, or when it was skipped (0 reps). */
export function moveComplete(m: MoveRecord): boolean {
  return m.override !== null || m.cameraCounted >= m.target
}

export function endFocus(s: ActiveSession, now: number, early: boolean): ActiveSession {
  return { ...s, focus: finishTimer(s.focus, now, early), phase: 'review' }
}

export function answerTask(s: ActiveSession, result: Exclude<TaskResult, null>): ActiveSession {
  return { ...s, taskResult: result, phase: 'move' }
}

export function applyOverride(s: ActiveSession, o: MoveOverride): ActiveSession {
  return { ...s, move: { ...s.move, override: o, completedAt: o.at } }
}

/**
 * Skips the set: no reps are claimed, it costs gym SR, and with the FPS lock on the game opens capped.
 * This is the only way past Move without the camera. Nobody types a count.
 */
export function skipSet(s: ActiveSession, at: number): ActiveSession {
  return applyOverride(s, { at, reason: 'other', choice: 'skip', selfReported: null, note: 'skipped' })
}

/** Skipped on purpose (as opposed to an override from an older version). */
export function isSkipped(m: MoveRecord): boolean {
  return m.override?.note === 'skipped'
}

export function markReady(s: ActiveSession, now: number): ActiveSession {
  return { ...s, phase: 'ready', readyAt: now, move: { ...s.move, completedAt: s.move.completedAt ?? now } }
}

/** Restores a session from a snapshot after the app restarted (cleanly or not). */
export function recoverSession(s: ActiveSession): ActiveSession {
  return { ...s, focus: recoverTimer(s.focus, s.savedAt) }
}

export function toRecord(s: ActiveSession, status: SessionRecord['status'], now: number): SessionRecord {
  return {
    id: s.id,
    startedAt: s.createdAt,
    completedAt: now,
    status,
    routine: s.routine,
    task: s.task,
    focus: {
      measuredMs: Math.round(s.focus.endedAt !== null ? s.focus.accumulatedMs : s.focus.accumulatedMs),
      targetMs: s.focus.targetMs,
      pauseCount: s.focus.pauses.length,
      endedEarly: s.focus.endedEarly
    },
    taskResult: s.taskResult,
    move: s.move,
    launches: [],
    matches: s.match ? [s.match] : []
  }
}

/**
 * A set on its own, from the set coach (after a game, or on the work loop): no focus block, straight to Move.
 * The focus timer is a finished zero, so it's recorded honestly as no focus time.
 */
export function quickSet(routine: Routine, label: string, now: number, id: string, match?: MatchRecord): ActiveSession {
  const s = newSession({ ...routine, gameId: null }, label, now, id)
  return { ...s, phase: 'move', focus: finishTimer({ ...startTimer(0, now) }, now, false), ...(match ? { match } : {}) }
}

export function isQuickSet(s: Pick<ActiveSession, 'focus'>): boolean {
  return s.focus.targetMs === 0
}
