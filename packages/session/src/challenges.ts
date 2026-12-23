/**
 * Viewer challenges (pure). Chat commands like "!pushups 20" and channel-point redemptions become a queue of
 * Move sets for the streamer. The streamer stays in charge: per-viewer and global cooldowns, a cap on reps per
 * challenge and per stream, a pause-all switch, and nothing outside the exercises they allow.
 * The Twitch connection (EventSub) feeds `ChallengeInput`s in; the app turns the queue head into a Move set.
 */
export interface ChallengeRules {
  enabled: boolean
  paused: boolean
  /** Exercise ids viewers may pick, e.g. ['push_up', 'squat']. */
  allowed: readonly string[]
  maxRepsPerChallenge: number
  maxRepsPerStream: number
  /** Same viewer can't challenge again for this long. */
  viewerCooldownMs: number
  /** Minimum time between any two accepted challenges. */
  globalCooldownMs: number
  maxQueue: number
}

export const DEFAULT_CHALLENGE_RULES: ChallengeRules = {
  enabled: false, paused: false, allowed: ['push_up', 'squat'], maxRepsPerChallenge: 25, maxRepsPerStream: 300,
  viewerCooldownMs: 10 * 60_000, globalCooldownMs: 60_000, maxQueue: 5
}

export interface ChallengeInput {
  source: 'chat' | 'redemption'
  viewer: string
  exerciseId: string
  reps: number
  at: number
}

export interface Challenge extends ChallengeInput { id: string }

export interface ChallengeState {
  queue: Challenge[]
  /** Reps accepted this stream (queued or done). */
  streamReps: number
  lastAcceptedAt: number | null
  lastByViewer: Record<string, number>
  done: Challenge[]
}

export const emptyChallengeState = (): ChallengeState => ({ queue: [], streamReps: 0, lastAcceptedAt: null, lastByViewer: {}, done: [] })

export type ChallengeVerdict =
  | { ok: true; challenge: Challenge; reps: number; trimmed: boolean }
  | { ok: false; reason: 'off' | 'paused' | 'exercise' | 'reps' | 'viewer_cooldown' | 'global_cooldown' | 'queue_full' | 'stream_cap' }

/** Chat command aliases → exercise ids. */
const ALIASES: Record<string, string> = {
  pushups: 'push_up', pushup: 'push_up', 'push-ups': 'push_up', squats: 'squat', squat: 'squat',
  situps: 'sit_up', situp: 'sit_up', kneepushups: 'knee_push_up'
}

/** Parses "!pushups 20" style messages. Returns null for anything else (most chat). */
export function parseChatCommand(text: string): { exerciseId: string; reps: number } | null {
  const m = /^!([a-z-]+)\s+(\d{1,4})\b/i.exec(text.trim())
  if (!m) return null
  const exerciseId = ALIASES[m[1]!.toLowerCase()]
  if (!exerciseId) return null
  return { exerciseId, reps: Number(m[2]) }
}

/**
 * Reads a channel-point reward like "20 Push-ups" or "Squats x15". If the title has no number, a number typed
 * by the viewer counts. Rewards that name no known exercise are ignored (most rewards aren't for LevelUp).
 */
export function parseRedemption(rewardTitle: string, userInput = ''): { exerciseId: string; reps: number } | null {
  const words = rewardTitle.toLowerCase().replace(/[^a-z0-9- ]/g, ' ').split(/\s+/).filter(Boolean)
  const exerciseId = words.map((w) => ALIASES[w.replace(/x\d+$/, '')]).find(Boolean)
  if (!exerciseId) return null
  const n = /(\d{1,4})/.exec(rewardTitle) ?? /(\d{1,4})/.exec(userInput)
  if (!n) return null
  return { exerciseId, reps: Number(n[1]) }
}

/**
 * Decides whether a challenge is accepted. Too many reps are trimmed to the cap (and to what's left of the stream
 * cap) rather than refused, so a viewer's "!pushups 500" still lands as a fair set.
 */
export function offerChallenge(s: ChallengeState, r: ChallengeRules, input: ChallengeInput): { state: ChallengeState; verdict: ChallengeVerdict } {
  const no = (reason: Extract<ChallengeVerdict, { ok: false }>['reason']): { state: ChallengeState; verdict: ChallengeVerdict } => ({ state: s, verdict: { ok: false, reason } })
  if (!r.enabled) return no('off')
  if (r.paused) return no('paused')
  if (!r.allowed.includes(input.exerciseId)) return no('exercise')
  if (!Number.isFinite(input.reps) || input.reps < 1) return no('reps')
  const viewer = input.viewer.toLowerCase()
  const lastViewer = s.lastByViewer[viewer]
  if (lastViewer !== undefined && input.at - lastViewer < r.viewerCooldownMs) return no('viewer_cooldown')
  if (s.lastAcceptedAt !== null && input.at - s.lastAcceptedAt < r.globalCooldownMs) return no('global_cooldown')
  if (s.queue.length >= r.maxQueue) return no('queue_full')
  const left = r.maxRepsPerStream - s.streamReps
  if (left <= 0) return no('stream_cap')
  const reps = Math.min(Math.floor(input.reps), r.maxRepsPerChallenge, left)
  const challenge: Challenge = { ...input, viewer, reps, id: `${input.at}-${viewer}` }
  return {
    state: { ...s, queue: [...s.queue, challenge], streamReps: s.streamReps + reps, lastAcceptedAt: input.at, lastByViewer: { ...s.lastByViewer, [viewer]: input.at } },
    verdict: { ok: true, challenge, reps, trimmed: reps < input.reps }
  }
}

/** The streamer finished the set at the head of the queue (camera-counted, like every set). */
export function completeHead(s: ChallengeState): ChallengeState {
  const [head, ...rest] = s.queue
  return head ? { ...s, queue: rest, done: [...s.done, head] } : s
}

/** Skip the head; its reps go back to the stream allowance. */
export function skipHead(s: ChallengeState): ChallengeState {
  const [head, ...rest] = s.queue
  return head ? { ...s, queue: rest, streamReps: Math.max(0, s.streamReps - head.reps) } : s
}

/** Short chat reply for a verdict. Friendly, never sarcastic at viewers. */
export function challengeReply(v: ChallengeVerdict, viewer: string, exerciseName: string): string | null {
  if (v.ok) return `@${viewer} challenge accepted: ${v.reps} ${exerciseName}${v.trimmed ? ' (capped)' : ''}. Queued!`
  switch (v.reason) {
    case 'paused': return `@${viewer} challenges are paused right now.`
    case 'viewer_cooldown': return `@${viewer} one challenge every few minutes, try again soon.`
    case 'queue_full': return `@${viewer} the queue is full. Give it a minute.`
    case 'stream_cap': return `@${viewer} that's the rep cap for this stream. Thanks for pushing!`
    case 'exercise': return `@${viewer} that exercise isn't on the menu today.`
    default: return null
  }
}

/** The next ready check's Move set: the queue head's exercise and reps, everything else from the routine. */
export function routineForChallenge<R extends { exerciseId: string; reps: number }>(routine: R, head: Challenge | undefined): R {
  return head ? { ...routine, exerciseId: head.exerciseId, reps: head.reps } : routine
}

/**
 * A viewer's challenge joins a set you already owe: their exercise, and whichever count is higher. Chat can raise the
 * price of a loss, never talk it down.
 */
export function owedWithChallenge<R extends { exerciseId: string; reps: number }>(routine: R, head: Challenge | undefined): R {
  return head ? { ...routine, exerciseId: head.exerciseId, reps: Math.max(routine.reps, head.reps) } : routine
}

/** Whether a finished set answers the queue head (same exercise, at least the reps). Lets a restarted app still credit it. */
export function setAnswersChallenge(move: { exerciseId: string; target: number }, head: Challenge | undefined): boolean {
  return Boolean(head && head.exerciseId === move.exerciseId && move.target >= head.reps)
}
