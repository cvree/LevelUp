import type { ActiveSession, MatchRecord, MoveOverride, MoveRecord, Routine, SessionRecord } from './schemas'

/**
 * A ready check: a set, then your game. `task` is a short label for history. LevelUp once put a study timer first
 * (cv, 2026-12-24: "this focus stuff has to go"); the record keeps its place so old history still reads.
 */
export function newSession(routine: Routine, task: string, now: number, id: string): ActiveSession {
  return {
    version: 1,
    id,
    createdAt: now,
    savedAt: now,
    routine,
    task: task.trim().slice(0, 200),
    phase: 'move',
    focus: { targetMs: 0, accumulatedMs: 0, runningSince: null, startedAt: now, endedAt: now, endedEarly: false, pauses: [] },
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

/**
 * A session saved by a version that still had the study timer goes straight to its set. The time measured up to the
 * last save is kept in its record.
 */
export function recoverSession(s: ActiveSession): ActiveSession {
  if (s.phase !== 'focus' && s.phase !== 'review') return s
  const f = s.focus
  const ran = f.runningSince === null ? 0 : Math.max(0, s.savedAt - f.runningSince)
  const accumulatedMs = Math.min(f.targetMs, f.accumulatedMs + ran)
  return { ...s, phase: 'move', focus: { ...f, accumulatedMs, runningSince: null, endedAt: f.endedAt ?? s.savedAt, endedEarly: accumulatedMs < f.targetMs } }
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
      measuredMs: Math.round(s.focus.accumulatedMs),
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

/** A set with no game to launch after it: from the alarm, between games, or with no game picked. */
export function quickSet(routine: Routine, label: string, now: number, id: string, match?: MatchRecord): ActiveSession {
  return { ...newSession({ ...routine, gameId: null }, label, now, id), ...(match ? { match } : {}) }
}

export function isQuickSet(s: Pick<ActiveSession, 'focus' | 'routine'>): boolean {
  return s.focus.targetMs === 0 && s.routine.gameId === null
}
