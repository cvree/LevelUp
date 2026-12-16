import { describe, expect, it } from 'vitest'
import { DEFAULT_CHALLENGE_RULES, challengeReply, parseRedemption, routineForChallenge, setAnswersChallenge, completeHead, emptyChallengeState, offerChallenge, parseChatCommand, skipHead, type ChallengeRules } from '@readyup/session'

const R: ChallengeRules = { ...DEFAULT_CHALLENGE_RULES, enabled: true }
const T = 1_765_000_000_000
const offer = (viewer: string, reps: number, at: number, exerciseId = 'push_up') => ({ source: 'chat' as const, viewer, exerciseId, reps, at })

describe('chat commands', () => {
  it('parses !pushups N and friends, ignores everything else', () => {
    expect(parseChatCommand('!pushups 20')).toEqual({ exerciseId: 'push_up', reps: 20 })
    expect(parseChatCommand('  !Squats 15 lets go')).toEqual({ exerciseId: 'squat', reps: 15 })
    expect(parseChatCommand('pushups 20')).toBeNull()
    expect(parseChatCommand('!dance 20')).toBeNull()
    expect(parseChatCommand('!pushups')).toBeNull()
  })
  it('reads channel-point rewards that name an exercise', () => {
    expect(parseRedemption('20 Push-ups')).toEqual({ exerciseId: 'push_up', reps: 20 })
    expect(parseRedemption('Squats x15')).toEqual({ exerciseId: 'squat', reps: 15 })
    expect(parseRedemption('Make me do pushups', '12 please')).toEqual({ exerciseId: 'push_up', reps: 12 })
    expect(parseRedemption('Hydrate!')).toBeNull()
  })
})

describe('viewer challenges', () => {
  it('are off by default and respect the pause switch', () => {
    expect(offerChallenge(emptyChallengeState(), DEFAULT_CHALLENGE_RULES, offer('a', 10, T)).verdict).toEqual({ ok: false, reason: 'off' })
    expect(offerChallenge(emptyChallengeState(), { ...R, paused: true }, offer('a', 10, T)).verdict).toEqual({ ok: false, reason: 'paused' })
  })

  it('trim greedy challenges to the cap instead of refusing', () => {
    const { verdict } = offerChallenge(emptyChallengeState(), R, offer('Big', 500, T))
    expect(verdict).toMatchObject({ ok: true, reps: 25, trimmed: true })
    if (verdict.ok) expect(challengeReply(verdict, 'big', 'push-ups')).toBe('@big challenge accepted: 25 push-ups (capped). Queued!')
  })

  it('enforce per-viewer and global cooldowns, the queue size and allowed exercises', () => {
    let s = offerChallenge(emptyChallengeState(), R, offer('a', 10, T)).state
    expect(offerChallenge(s, R, offer('A', 10, T + 120_000)).verdict).toEqual({ ok: false, reason: 'viewer_cooldown' })
    expect(offerChallenge(s, R, offer('b', 10, T + 30_000)).verdict).toEqual({ ok: false, reason: 'global_cooldown' })
    expect(offerChallenge(s, R, offer('b', 10, T + 61_000, 'sit_up')).verdict).toEqual({ ok: false, reason: 'exercise' })
    for (let i = 0; i < 4; i++) s = offerChallenge(s, R, offer(`v${i}`, 5, T + 61_000 * (i + 1))).state
    expect(s.queue).toHaveLength(5)
    expect(offerChallenge(s, R, offer('late', 5, T + 61_000 * 6)).verdict).toEqual({ ok: false, reason: 'queue_full' })
  })

  it('stop at the stream cap, and give skipped reps back', () => {
    const rules = { ...R, maxRepsPerStream: 30, globalCooldownMs: 0 }
    let s = offerChallenge(emptyChallengeState(), rules, offer('a', 25, T)).state
    const second = offerChallenge(s, rules, offer('b', 25, T + 1))
    expect(second.verdict).toMatchObject({ ok: true, reps: 5 })
    s = second.state
    expect(offerChallenge(s, rules, offer('c', 5, T + 2)).verdict).toEqual({ ok: false, reason: 'stream_cap' })
    s = completeHead(s)
    expect(s.done.map((c) => c.viewer)).toEqual(['a'])
    s = skipHead(s)
    expect(s.streamReps).toBe(25)
    expect(s.queue).toEqual([])
  })

  it('turns the queue head into the next set and recognises when a set answers it', () => {
    const head = { id: 'x', source: 'chat' as const, viewer: 'nightowl', exerciseId: 'squat', reps: 25, at: 1 }
    const routine = { focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: null }
    expect(routineForChallenge(routine, head)).toEqual({ focusMinutes: 25, exerciseId: 'squat', reps: 25, gameId: null })
    expect(routineForChallenge(routine, undefined)).toBe(routine)
    expect(setAnswersChallenge({ exerciseId: 'squat', target: 25 }, head)).toBe(true)
    expect(setAnswersChallenge({ exerciseId: 'push_up', target: 25 }, head)).toBe(false)
    expect(setAnswersChallenge({ exerciseId: 'squat', target: 25 }, undefined)).toBe(false)
  })
})
