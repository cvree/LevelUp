import { exerciseById } from '@readyup/exercise'
import { MAX_SNOOZES, cleanStreak, fighterState, formatGymRank, isFlawless, isQuickSet, isSkipped, localDayKey, gymRank, moveTotal, progressState, rankValue, remainingMs } from '@readyup/session'
import type { WidgetState } from '../../../shared/ipc'
import { owedSet } from './controller'
import { useStore } from './store'

/**
 * Feeds the stream widget, the phone view and Discord Rich Presence. Only runs while one of them is switched on in Settings, sends at most a few small
 * text messages a second, and nothing at all while the widget is off.
 */
export function startWidgetFeed(now: () => number): void {
  let last = ''
  let timer: number | null = null
  const send = (): void => {
    const s = useStore.getState()
    if (!s.settings.streamWidget.enabled && !s.settings.discordPresence && !s.settings.phoneView.enabled) return
    const state = widgetState(now())
    const json = JSON.stringify(state)
    if (json === last) return
    last = json
    window.readyup.pushWidgetState(state)
  }
  const schedule = (): void => {
    if (timer !== null) return
    timer = window.setTimeout(() => {
      timer = null
      send()
    }, 120)
  }
  useStore.subscribe(schedule)
  // The focus countdown ticks once a second on stream.
  window.setInterval(() => {
    const s = useStore.getState()
    if ((s.settings.streamWidget.enabled || s.settings.phoneView.enabled) && s.active?.phase === 'focus') send()
    // Discord shows its own countdown from the end time, so it doesn't need ticks.
  }, 1000)
  schedule()
}

export function widgetState(t: number): WidgetState {
  const { settings, history, active, challenges, coach } = useStore.getState()
  const last = history.reduce<(typeof history)[number] | null>((a, r) => (!a || r.completedAt > a.completedAt ? r : a), null)
  const head = settings.challenges.enabled ? challenges?.state.queue[0] : undefined
  const p = progressState(history, t, settings.dailyQuota)
  const missed = new Set(p.days.filter((d) => d.missed && !d.frozen).map((d) => d.key))
  const f = fighterState(history, t, missed)
  const g = gymRank(history, t, settings.dailyQuota)
  const exerciseId = active?.move.exerciseId ?? settings.routine.exerciseId
  const def = exerciseById(exerciseId)
  // While a set is under way, today's quota includes the reps counted so far.
  const live = active && active.phase === 'move' ? active.move.cameraCounted : 0
  return {
    // A set between games has no Play step, so it never says READY: it ends as PAID.
    phase: active ? (active.phase === 'ready' && isQuickSet(active) ? 'move' : active.phase) : 'idle',
    focusRemainingMs: active ? remainingMs(active.focus, t) : null,
    focusTotalMs: active ? active.focus.targetMs : null,
    count: active ? moveTotal(active.move) : 0,
    target: active ? active.move.target : settings.routine.reps,
    unit: def.copy.unit.slice(0, 40),
    exercise: def.name.slice(0, 40),
    level: p.level,
    xpIntoLevel: p.xpIntoLevel,
    xpForNextLevel: p.xpForNextLevel,
    streak: p.streak,
    quotaReps: p.today.reps + live,
    quota: p.quota,
    fighter: { legs: f.muscles.legs.growth, arms: f.muscles.arms.growth, chest: f.muscles.chest.growth, core: f.muscles.core.growth },
    challenge: head
      ? { id: head.id.slice(0, 80), viewer: head.viewer.slice(0, 40), reps: head.reps, exercise: exerciseById(head.exerciseId).name.slice(0, 40), waiting: (challenges?.state.queue.length ?? 1) - 1 }
      : null,
    gymRank: g.placed ? { name: formatGymRank(g), step: rankValue(g), sr: g.sr } : null,
    owed: coach?.enabled && coach.owedSince !== null && !active ? owedView(coach.owedSince, MAX_SNOOZES - coach.snoozesLeft) : null,
    lastSet: last && last.status === 'ready' && localDayKey(last.completedAt) === localDayKey(t)
      ? { id: last.id, reps: last.move.cameraCounted, skipped: isSkipped(last.move), flawless: isFlawless(last.move), sr: g.events.find((e) => e.sessionId === last.id)?.delta ?? 0 }
      : null,
    clean: cleanStreak(history, active?.phase === 'move' ? active.move.clean : undefined).now
  }
}

function owedView(since: number, snoozes: number): WidgetState['owed'] {
  const { plan, routine } = owedSet()
  return { reps: routine.reps, unit: exerciseById(routine.exerciseId).copy.unit.slice(0, 40), since, snoozes, lost: plan.verdict === 'loss' }
}
