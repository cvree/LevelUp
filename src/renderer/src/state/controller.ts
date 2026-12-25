import {
  formatRank, newRankGear, seasonTrack, answerTask, isSkipped, skipSet, coachSet, isQuickSet, quickSet, routineForChallenge, setAnswersChallenge, elapsedMs, endFocus, flexDueAt, flexPlan, isDone, markReady, moveComplete, newSession, pauseTimer, resumeTimer, toRecord,
  type ActiveSession, type CoachSet, type OwRole, type OwTier, type RankChange, type SeasonTrack, type FlexPlan, type MatchResult, type FlexSlot, type TaskResult,
  NO_RUN, cleanStep, owedWithChallenge, type Routine,
  PLACEMENT_MATCHES, gymRank, gymMoment, type GymRank
} from '@readyup/session'
import { EXERCISE_NAMES, exerciseById } from '@readyup/exercise'
import type { CoachView, RankView, Settings, SettingsPatch } from '@shared/ipc'
import { engine, type TallyView } from '../engine/engine'
import { useApp } from '../engine/store'
import { play, played, usePack as applyPack } from './sound'
import { renderCue } from './cues'
import { useStore, type Screen, type SettingsTab } from './store'
import { startWidgetFeed } from './widget-feed'
import { MatchListener } from '../engine/match-listen'

const SETUP_VALID_MS = 7 * 24 * 3600_000
const SAVE_EVERY_MS = 5000

let clockBase = Date.now()
let scale = 1
/** Epoch ms. Accelerated only in end-to-end tests. */
export function now(): number {
  return scale === 1 ? Date.now() : Math.round(clockBase + (Date.now() - clockBase) * scale)
}

const api = (): typeof window.readyup => window.readyup
const get = useStore.getState
const set = useStore.setState

function uid(): string {
  return crypto.randomUUID()
}

// ---------------------------------------------------------------- boot

export async function boot(): Promise<void> {
  const [settings, runtime, history, active] = await Promise.all([
    api().getSettings(), api().getRuntimeConfig(), api().listHistory(), api().loadActiveSession()
  ])
  scale = runtime.timeScale
  clockBase = Date.now()
  set({ settings, runtime, history, active, recovered: active !== null })
  applyMotion(settings)
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => applyMotion(get().settings))
  api().onPower(onPower)
  api().onChallenge((challenges) => {
    const before = get().challenges
    if (before && challenges.state.queue.length > before.state.queue.length) play('chat')
    set({ challenges })
  })
  void api().challengeState().then((challenges) => set({ challenges }))
  api().onFpsLock((e) => {
    if (e.closed && e.status.state === 'locked') toast(`Overwatch closed. Your next game is locked at ${e.status.fps} FPS until you earn it: start a ready check.`)
  })
  reportBusy(active)
  listener = new MatchListener(api(), runtime.e2e)
  api().onCoach(onCoach)
  api().onQuitGuard((game) => set({ quitGuard: { game } }))
  void api().coachState().then(onCoach)
  api().onUpdate((update) => set({ update }))
  void api().updateState().then((update) => set({ update }))
  api().onRank(onRank)
  void api().rankState().then((rank) => { set({ rank }); lastWorn = track()?.worn.length ?? null })
  useStore.subscribe((s, prev) => { if (s.history !== prev.history) checkNewGear() })
  if (settings.flexCheck.enabled) void refreshFlex()
  void api().soundPack().then(applyPack)
  engine.onTally(onTally)
  // Phones that scan the camera QR code are answered from here on (only while Phone camera is switched on in main).
  engine.listenForPhone()
  if (active && active.phase === 'move') engine.setExercise(active.move.exerciseId, { cameraCounted: active.move.cameraCounted })
  set({ screen: settings.onboarded ? 'lobby' : 'onboarding' })
  // First run: add the games already installed on this PC (local, read-only), once.
  if (!settings.gamesScanned) void findGames().then((added) => { if (added.length && get().screen === 'lobby') toast(`Found ${added.join(', ')}. Pick which one your ready check launches in Settings.`) })
  // Featherweight when idle: the pose model loads only once a ready check is under way (during Focus there is
  // plenty of time), so LevelUp sitting on the Lobby or in the tray stays light. Camera screens load it too.
  if (active && active.phase !== 'ready') warmSoon()
  startWidgetFeed(now)
  if (runtime.e2e) Object.assign(window, { __readyup: { engine, store: useStore, engineStore: useApp, controller: exported, listener, played, renderCue } })
}

function applyMotion(s: Settings): void {
  const system = matchMedia('(prefers-reduced-motion: reduce)').matches
  const reduced = s.motion === 'reduced' || (s.motion === 'system' && system)
  document.documentElement.dataset.motion = reduced ? 'reduced' : 'full'
  set({ reducedMotion: reduced })
}

// ---------------------------------------------------------------- Overwatch rank and the season track

/** The season track from the current rank file and history, or null before it loads. */
export function track(s = get()): SeasonTrack | null {
  return s.rank ? seasonTrack(s.rank.file, s.history, s.settings.owRank.focus, s.settings.owRank.goal) : null
}

// ---------------------------------------------------------------- gym rank

/** Your gym rank, replayed from history (nothing stored). */
export function gym(s = get()): GymRank {
  return gymRank(s.history, now(), s.settings.dailyQuota)
}

/** Placement done or a new division: the takeover. Returns a short SR note for the quick-set toast. */
function gymNews(before: GymRank, after: GymRank): string {
  const m = gymMoment(before, after)
  if (m?.kind === 'placed') moment('Placed', m.title, null)
  else if (m?.kind === 'tier_up' || m?.kind === 'promoted') moment('Rank up', m.title, null)
  const last = after.events.at(-1)
  if (!last || last.kind === 'unranked' || last.at < now() - 60_000) return ''
  return last.placement ? ` Placement ${PLACEMENT_MATCHES - after.placementsLeft} of ${PLACEMENT_MATCHES}.` : ` ${last.delta >= 0 ? '+' : '−'}${Math.abs(last.delta)} SR.`
}

let lastWorn: number | null = null
let momentKey = 0

function moment(tag: string, title: string, gear: string | null): void {
  play('rankup')
  // The toast carries the news (and reaches screen readers); full motion adds the brief takeover.
  toast(`${tag}: ${title}.${gear ? ` New gear: ${gear}.` : ''}`)
  if (!get().reducedMotion) set({ rankMoment: { tag, title, gear, key: ++momentKey } })
}

/** A rung's gear became worn (either lane caught up): celebrate it once. */
function checkNewGear(before?: SeasonTrack | null): void {
  const t = track()
  if (!t) return
  if (lastWorn !== null && t.worn.length > lastWorn) {
    const fresh = before ? newRankGear(before, t) : t.rungs.filter((r) => r.worn).slice(lastWorn).map((r) => r.name)
    if (fresh.length) moment('Season gear', 'Earned in game and in the gym', fresh.join(', '))
  }
  lastWorn = t.worn.length
}

function onRank(rank: RankView): void {
  const before = track()
  set({ rank })
  const up = rank.changes.filter((c): c is RankChange & { kind: 'tier_up' | 'promoted' } => c.kind === 'tier_up' || c.kind === 'promoted')
  const best = up.sort((a, b) => (b.kind === 'tier_up' ? 1 : 0) - (a.kind === 'tier_up' ? 1 : 0))[0]
  const after = track()
  const fresh = before && after ? newRankGear(before, after) : []
  if (best) {
    moment(best.kind === 'tier_up' ? 'Rank up' : 'Promoted', formatRank(best.to), fresh.length ? fresh.join(', ') : null)
    lastWorn = after?.worn.length ?? lastWorn
  } else checkNewGear(before)
}

export async function setRank(role: OwRole, tier: OwTier, division: number): Promise<void> {
  onRank(await api().rankSetManual({ role, tier, division }))
}

export async function checkRankNow(): Promise<void> {
  const v = await api().rankCheck()
  onRank(v)
  const o = v.file.lastCheck?.outcome
  if (o === 'not_found') toast("Couldn't find that BattleTag. Check the spelling and the number after the #.", 'error')
  else if (o === 'no_ranks') toast('No ranks on that profile. Set it to public in Overwatch (Options, Social, Career profile visibility), or play a competitive game this season.', 'error')
  else if (o === 'error') toast("Couldn't reach the Overwatch profile site. Try again in a bit, or type your rank in.", 'error')
}

export async function newSeason(): Promise<void> {
  const v = await api().rankNewSeason()
  set({ rank: v })
  lastWorn = track()?.worn.length ?? null
}

// ---------------------------------------------------------------- navigation and settings

/** Screens you walk to yourself. The rest arrive with a sound of their own, or should stay quiet. */
const SWOOSH: ReadonlySet<Screen> = new Set(['lobby', 'season', 'history', 'settings'])

export function go(screen: Screen, returnTo: Screen | null = null): void {
  // An alarm that started where it couldn't take over (camera setup from Settings) is waiting at the next screen it can.
  const { coach, settings, screen: from } = get()
  const waited = coach?.ringing === true && settings.onboarded && from !== 'alarm' && !ALARM_OK.has(from) && ALARM_OK.has(screen)
  if (screen === 'move') play('start')
  else if (from !== screen && !waited && SWOOSH.has(screen)) play('swoosh')
  set({ screen: waited ? 'alarm' : screen, returnTo, toast: null })
}

/** Opens Settings on the tab that holds what you came for. */
export function goSettings(settingsTab: SettingsTab): void {
  set({ settingsTab })
  go('settings')
}

export function toast(text: string, tone: 'info' | 'error' = 'info'): void {
  set({ toast: { text, tone } })
}

export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  const settings = await api().updateSettings(patch)
  set({ settings })
  applyMotion(settings)
  return settings
}

export async function finishOnboarding(): Promise<void> {
  await updateSettings({ onboarded: true })
  go('lobby')
}

/** Loads the tracker quietly in the background so Move starts instantly. The camera stays off. */
function warmSoon(): void {
  const idle = (cb: () => void): void => void ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 3000 }) : setTimeout(cb, 1500))
  idle(() => engine.warmModel())
}

// ---------------------------------------------------------------- persistence

let lastSave = 0
async function persist(a: ActiveSession | null): Promise<void> {
  set({ active: a })
  reportBusy(a)
  if (!a) {
    await api().clearActiveSession()
    return
  }
  const stamped = { ...a, savedAt: now() }
  lastSave = Date.now()
  set({ active: stamped })
  await api().saveActiveSession(stamped)
}

// ---------------------------------------------------------------- set coach

let lastBusy: boolean | null = null
/** The coach never rings over a ready check that's under way. */
function reportBusy(a: ActiveSession | null): void {
  const busy = a !== null && a.phase !== 'ready'
  if (busy !== lastBusy) api().coachBusy(busy)
  lastBusy = busy
}

/** Screens the alarm may take over. Never Focus, a set, camera setup or onboarding. */
const ALARM_OK: ReadonlySet<Screen> = new Set(['lobby', 'history', 'settings', 'ready', 'setdone', 'flex', 'diagnostics', 'season'])

let listener: MatchListener | null = null
function onCoach(v: CoachView): void {
  set({ coach: v })
  listener?.sync(v.listen)
  const s = get().screen
  if (v.ringing && ALARM_OK.has(s) && get().settings.onboarded) go('alarm')
  else if (!v.ringing && s === 'alarm') go('lobby')
}

export async function snoozeAlarm(): Promise<void> {
  const v = await api().coachSnooze()
  set({ coach: v })
  play('snooze')
  go('lobby')
  if (v.snoozedUntil) toast(`Five minutes. ${v.snoozesLeft === 0 ? 'That was your last snooze.' : `${v.snoozesLeft} snooze${v.snoozesLeft === 1 ? '' : 's'} left.`}`)
}

/** The quit guard: keep LevelUp running (the default), or quit after the hold. */
export function keepRunning(): void {
  set({ quitGuard: null })
  void api().quitKeep()
}
export async function quitAnyway(): Promise<void> {
  set({ quitGuard: null })
  await api().quitConfirm()
}

/** The match end was a false alarm: take it back and get out of the way. LevelUp keeps watching. */
export async function stillInMatch(): Promise<void> {
  const v = await api().coachNotOver()
  set({ coach: v })
  go('lobby')
  toast('Got it. Back to your match. LevelUp keeps watching for the end.')
}

/**
 * The set the alarm asks for. Loss = more reps (cv): the end screen's VICTORY or DEFEAT picks the size; `said` is the
 * result you told LevelUp yourself when it couldn't read one.
 */
export function coachSetFor(settings: Settings, coach: CoachView | null, said?: MatchResult): CoachSet {
  const results = said ? [said] : coach && coach.reason !== 'work' ? coach.results : []
  return coachSet(results, settings.coach.resultReps, settings.routine.reps)
}

/**
 * The set the alarm asks for, with a waiting viewer challenge folded in: chat's exercise, and the higher of the two
 * counts, so chat can raise what you owe and never lower it.
 */
export function owedSet(s = get(), said?: MatchResult): { plan: CoachSet; routine: Routine; viewer: string | null } {
  const plan = coachSetFor(s.settings, s.coach, said)
  const head = s.settings.challenges.enabled ? s.challenges?.state.queue[0] : undefined
  return { plan, routine: owedWithChallenge({ ...s.settings.routine, reps: plan.reps }, head), viewer: head?.viewer ?? null }
}

/** What the alarm pulled you away from, so the finish can hand you back to it. */
let cameFrom: string | null = null

/** The set Home offers: the one you owe if an alarm is snoozed, otherwise your routine's (chat can raise either). */
export function homeSet(s = get()): Routine {
  if (s.coach && s.coach.owedSince !== null) return owedSet(s).routine
  return owedWithChallenge(s.settings.routine, s.settings.challenges.enabled ? s.challenges?.state.queue[0] : undefined)
}

/** A set you start yourself from Home. No focus block, no alarm needed. It can't stand in for a bigger one you owe. */
export async function startJustASet(): Promise<void> {
  const { active, coach } = get()
  if (active) return
  if (coach && coach.owedSince !== null) return startCoachSet()
  cameFrom = coach?.mode === 'game' ? coach.game : null
  await beginSet(quickSet(homeSet(), 'Just a set', now(), uid()))
}

/** The finish moment is over: LevelUp steps aside and your game (or your work) comes back. */
export async function backFromSet(): Promise<void> {
  const back = get().finished?.backTo ?? null
  if (back) play('back')
  set({ finished: null })
  go('lobby')
  if (back) await api().coachBack()
}

/** Stay in LevelUp after the finish moment. */
export function stayAfterSet(): void {
  set({ finished: null })
  go('lobby')
}

/** The alarm's main action: a set on its own, straight to Move (camera setup first if it's due). */
export async function startCoachSet(said?: 'loss'): Promise<void> {
  const { coach, active } = get()
  if (active && active.phase === 'ready') await api().clearActiveSession()
  const label = coach?.reason === 'work' ? 'Work-loop set' : coach?.game ? `Set after ${coach.game}` : 'Set between games'
  const { plan, routine } = owedSet(get(), said)
  cameFrom = coach?.reason === 'work' ? 'work' : coach?.mode === 'game' ? coach.game : null
  const match = plan.verdict ? { at: now(), result: plan.verdict, note: said ? 'you said' : 'end screen' } : undefined
  const s = quickSet(routine, label, now(), uid(), match)
  api().log('coach.set_started', { reason: coach?.reason ?? null, verdict: plan.verdict, said: said ?? null, reps: routine.reps })
  await beginSet(s)
}

/** Reps in the set the last setup step offers: enough to feel it, short enough to do right now. */
export const FIRST_SET_REPS = 5
const FIRST_SET = 'First set'

/** First run: straight to a short, real, camera-counted set, instead of a focus block before anything happens. */
export async function startFirstSet(): Promise<void> {
  const settings = await updateSettings({ onboarded: true })
  const s = quickSet({ ...settings.routine, reps: FIRST_SET_REPS }, FIRST_SET, now(), uid())
  api().log('onboarding.first_set', { exercise: s.move.exerciseId })
  await beginSet(s)
}

/** A set with no focus block: straight to Move, through camera setup if it's due. */
async function beginSet(s: ActiveSession): Promise<void> {
  set({ recovered: false })
  await persist(s)
  engine.setExercise(s.move.exerciseId)
  warmSoon()
  const last = get().settings.lastSetupOkAt
  const [to, returnTo]: [Screen, Screen | null] = last === null || now() - last > SETUP_VALID_MS ? ['setup', 'move'] : ['move', null]
  // Today's flex check may come first, just before the set.
  if (!flexInterrupt('before', to, returnTo)) go(to, returnTo)
}

// ---------------------------------------------------------------- focus

export async function startFocus(task: string): Promise<void> {
  const { settings, active } = get()
  if (active && active.phase === 'ready') await api().clearActiveSession()
  // A viewer's challenge, if one is waiting, becomes this ready check's Move set.
  const head = get().challenges?.state.queue[0]
  const s = newSession(routineForChallenge(settings.routine, head), task, now(), uid())
  set({ recovered: false, sleptDuringFocus: false })
  await persist(s)
  api().log('session.focus_started', { focusMinutes: settings.routine.focusMinutes })
  warmSoon()
  go('focus')
}

export function togglePause(): void {
  const a = get().active
  if (!a || a.phase !== 'focus') return
  const f = a.focus.runningSince === null ? resumeTimer(a.focus, now()) : pauseTimer(a.focus, now(), 'user')
  set({ sleptDuringFocus: false, recovered: false })
  void persist({ ...a, focus: f })
}

/** Called a few times a second by the Focus screen. */
export function focusTick(): void {
  const a = get().active
  if (!a || a.phase !== 'focus') return
  if (isDone(a.focus, now())) {
    void completeFocus(false)
    return
  }
  if (a.focus.runningSince !== null && Date.now() - lastSave > SAVE_EVERY_MS) void persist(a)
}

export async function completeFocus(early: boolean): Promise<void> {
  const a = get().active
  if (!a || a.phase !== 'focus') return
  const next = endFocus(a, now(), early)
  await persist(next)
  if (!early) {
    const mins = Math.round(next.focus.accumulatedMs / 60000)
    void api().notify('Focus done', `${mins} minute${mins === 1 ? '' : 's'} focused. Time to move.`)
  }
  go('review')
}

/** Today's flex check: which shot, and whether it comes before or after the set. Null while it's off. Wall-clock, like main. */
export function flexToday(t: number = Date.now()): FlexPlan | null {
  const { settings, flex, runtime } = get()
  if (!settings.flexCheck.enabled || !flex?.available) return null
  const plan = flexPlan(t, settings.flexCheck.salt, flex.taken)
  return runtime.flexSlot ? { ...plan, slot: runtime.flexSlot } : plan
}

/** Stops the ready check for today's flex check if it's due here. Returns false when the flow should carry on. */
function flexInterrupt(slot: FlexSlot, next: Screen, returnTo: Screen | null): boolean {
  const plan = flexToday()
  if (!plan || !flexDueAt(plan, slot)) return false
  // Wall-clock, not now(): the two minutes are real minutes even when tests speed up the focus timer.
  set({ flexPrompt: { slot, openedAt: Date.now(), next, returnTo } })
  api().log('flex.prompt', { slot })
  go('flex')
  return true
}

/** The flex check prompt is finished (kept or Not now): carry on with the ready check. */
export function flexPromptDone(): void {
  const p = get().flexPrompt
  set({ flexPrompt: null })
  if (!p) return
  go(p.next, p.returnTo)
}

/** Reloads the flex check list (dates only; photos stay encrypted until shown). */
export async function refreshFlex(): Promise<void> {
  const r = await api().flexList()
  set({ flex: { available: r.available, taken: r.entries.map((e) => e.takenAt) } })
}

function onPower(e: 'suspend' | 'resume'): void {
  const a = get().active
  if (e === 'suspend' && a && a.phase === 'focus' && a.focus.runningSince !== null) {
    set({ sleptDuringFocus: true })
    void persist({ ...a, focus: pauseTimer(a.focus, now(), 'sleep') })
  }
}

// ---------------------------------------------------------------- review → move

export async function answer(result: Exclude<TaskResult, null>): Promise<void> {
  const a = get().active
  if (!a || a.phase !== 'review') return
  const next = answerTask(a, result)
  await persist(next)
  engine.setExercise(next.move.exerciseId)
  const last = get().settings.lastSetupOkAt
  const [to, returnTo]: [Screen, Screen | null] = last === null || now() - last > SETUP_VALID_MS ? ['setup', 'move'] : ['move', null]
  // Today's flex check may come first, just before the set.
  if (!flexInterrupt('before', to, returnTo)) go(to, returnTo)
}

export async function setupPassed(): Promise<void> {
  await updateSettings({ lastSetupOkAt: now() })
  const back = get().returnTo ?? 'lobby'
  go(back)
}

let readyTimer: number | null = null

function onTally(t: TallyView): void {
  const a = get().active
  if (!a || a.phase !== 'move' || get().screen !== 'move') return
  const move = { ...a.move, cameraCounted: t.cameraCounted, clean: t.lastEvent ? cleanStep(a.move.clean ?? NO_RUN, t.lastEvent) : a.move.clean ?? NO_RUN }
  const next = { ...a, move }
  void persist(next)
  if (moveComplete(move) && readyTimer === null) {
    // A short beat so the final count registers before the lock-in.
    readyTimer = window.setTimeout(() => {
      readyTimer = null
      void goReady()
    }, 700)
  }
}

export async function switchExercise(id: string): Promise<void> {
  const a = get().active
  if (!a || a.phase !== 'move') return
  const next: ActiveSession = { ...a, move: { ...a.move, exerciseId: id, cameraCounted: 0, corrections: [], clean: NO_RUN } }
  engine.setExercise(id)
  await persist(next)
}

/** Trying the app out isn't a set you owe: backing out of the very first one, before any rep, leaves no mark. */
export function skipIsFree(a: ActiveSession | null, history: readonly unknown[]): boolean {
  return a !== null && a.task === FIRST_SET && isQuickSet(a) && a.move.cameraCounted === 0 && history.length === 0
}

/**
 * Skips the set. No reps are claimed and none can be typed: it is logged as skipped and costs SR, and with
 * the FPS lock on, the game opens capped. The camera is the only way to count reps.
 */
export async function skip(): Promise<void> {
  const a = get().active
  if (!a || a.phase !== 'move') return
  if (skipIsFree(a, get().history)) {
    await persist(null)
    go('lobby')
    toast('No problem. Your first set is here whenever you want it.')
    return
  }
  await persist(skipSet(a, now()))
  api().log('session.skip', {})
  await goReady()
}

async function goReady(): Promise<void> {
  const a = get().active
  if (!a || a.phase !== 'move') return
  const ready = markReady(a, now())
  await persist(ready)
  const gymBefore = gym()
  const history = await api().saveRecord(toRecord(ready, 'ready', now()))
  set({ history })
  const srNote = gymNews(gymBefore, gym())
  const head = get().challenges?.state.queue[0]
  let viewer: string | null = null
  if (head && ready.move.override === null && setAnswersChallenge(ready.move, head)) {
    viewer = head.viewer
    set({ challenges: await api().challengeComplete(head.id) })
    toast(`Challenge done: ${head.reps} ${exerciseById(head.exerciseId).name.toLowerCase()} for ${head.viewer}.`)
  }
  api().log('session.ready', { cameraCounted: ready.move.cameraCounted, corrections: ready.move.corrections.length, override: ready.move.override?.reason ?? null })
  // A finished set resets the coach. A skipped one only stops this alarm: the next game rings again. No fanfare either.
  const skipped = isSkipped(ready.move)
  set({ coach: await api().coachSetDone(skipped) })
  play(skipped ? 'skip' : 'done')
  if (isQuickSet(ready)) {
    await persist(null)
    const first = ready.task === FIRST_SET
    if (!skipped && !first) set({ finished: { id: ready.id, backTo: cameFrom, viewer } })
    const next: Screen = skipped || first ? 'lobby' : 'setdone'
    // Today's flex check may come right after the last rep.
    if (flexInterrupt('after', next, null)) return
    go(next)
    if (next === 'setdone') return
    if (skipped) {
      toast(`Set skipped.${srNote}${get().coach?.mode === 'game' ? ' The alarm is back after your next game.' : ''}`)
      return
    }
    const reps = `${ready.move.cameraCounted} ${exerciseById(ready.move.exerciseId).copy.unit}`
    if (history.length === 1) moment('First set', reps, null)
    toast(`${reps}, camera-counted.${history.length === 1 ? ' Your fighter just grew its first muscle.' : ''}${srNote}`)
    return
  }
  // Today's flex check may come right after the last rep, before the Ready moment.
  if (flexInterrupt('after', 'ready', null)) return
  go('ready')
}

// ---------------------------------------------------------------- ready → play

/** The game you picked. No pick means no game: LevelUp never falls back to whatever is first in the list. */
export function chosenGame(s: Settings = get().settings): Settings['games'][number] | null {
  return s.games.find((g) => g.id === s.routine.gameId) ?? null
}

/** Looks for installed games and adds new ones (never picks a default). */
export async function findGames(): Promise<string[]> {
  const r = await api().detectGames()
  set({ settings: r.settings })
  return r.added
}

export async function launch(): Promise<void> {
  const a = get().active
  const game = chosenGame()
  if (!game) {
    goSettings('games')
    return
  }
  const res = await api().launchGame(game.id, a?.id ?? null)
  if (!res.ok) {
    toast(res.error, 'error')
    return
  }
  play('launch')
  set({ history: await api().listHistory() })
  await persist(null)
  go('lobby')
  toast(res.capped
    ? `Opened ${game.name} at ${res.capped} FPS, because the set was skipped. Finish one next time to play at full speed.`
    : `Opened ${game.name}. Have a good session.`)
}

export function notNow(): void {
  go('lobby')
}

// ---------------------------------------------------------------- recovery

export function continueActive(): void {
  const a = get().active
  if (!a) return
  set({ recovered: false })
  warmSoon()
  if (a.phase === 'move') engine.setExercise(a.move.exerciseId, { cameraCounted: a.move.cameraCounted })
  go(a.phase === 'focus' ? 'focus' : a.phase)
}

export async function discardActive(): Promise<void> {
  const a = get().active
  if (!a) return
  if (a.phase !== 'ready' && elapsedMs(a.focus, now()) > 0) {
    const ended = a.focus.endedAt === null ? { ...a, focus: { ...a.focus, ...endFocus(a, now(), true).focus } } : a
    set({ history: await api().saveRecord(toRecord(ended, 'ended_early', now())) })
  }
  set({ recovered: false })
  await persist(null)
}

// ---------------------------------------------------------------- history

export async function logMatch(sessionId: string, result: 'win' | 'loss' | 'draw' | null): Promise<void> {
  set({ history: await api().addMatch(sessionId, { at: now(), result }) })
}

export async function deleteEverything(): Promise<void> {
  const settings = await api().deleteAllData('DELETE')
  set({ settings, history: [], active: null, recovered: false })
  applyMotion(settings)
  go('onboarding')
}

export function exerciseLabel(id: string): string {
  return EXERCISE_NAMES[id] ?? exerciseById(id).name
}

const exported = {
  startFocus, togglePause, completeFocus, answer, setupPassed, switchExercise, skip, launch, notNow, continueActive, discardActive,
  logMatch, updateSettings, finishOnboarding, go, goSettings, now, startCoachSet, startJustASet, backFromSet, stayAfterSet, snoozeAlarm, stillInMatch
}
