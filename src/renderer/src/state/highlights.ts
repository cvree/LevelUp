import {
  FILM_LAST_REPS, MAX_CLIPS, cutHighlights, duePeriods, highlightCues, highlightStory, inPeriod, isFlawless, periodAt, pickClips,
  type ActiveSession, type HighlightClip, type Period, type SessionRecord
} from '@readyup/session'
import type { HighlightsView } from '@shared/ipc'
import { SetFilm, type Footage } from '../engine/film'
import { engine } from '../engine/engine'
import { HL_H, HL_W, drawHighlightFrame, prepareHighlight, runVideos } from '../ui/highlight-clip'
import { recordRecap } from '../ui/recap-record'
import { loadCardFonts } from '../ui/share-card'
import { heatOf, loudest, renderCue, repNote } from './cues'
import { useStore } from './store'

/**
 * Highlight videos: films the last reps of a set while the switch is on, and cuts the week's or month's video when
 * nobody needs the PC for a game. Everything happens on this PC.
 */
const get = useStore.getState
const api = (): typeof window.readyup => window.readyup
const CHECK_MS = 20 * 60_000
/** A video that fails this often waits for the next start. */
const MAX_TRIES = 2

export async function refreshHighlights(): Promise<HighlightsView> {
  const highlights = await api().highlightsState()
  useStore.setState({ highlights })
  return highlights
}

// ---------------------------------------------------------------- filming

let film: SetFilm | null = null

/** Starts or drops the filming to match the set under way. Called whenever the screen or the count changes. */
function syncFilm(): void {
  const { active, screen, settings, highlights, runtime } = get()
  const armed = settings.highlights.enabled === true && highlights?.available === true && screen === 'move' && active?.phase === 'move'
  const left = armed ? active.move.target - active.move.cameraCounted : 0
  const near = armed && left <= FILM_LAST_REPS
  if (near && !film && left > 0) film = new SetFilm(engine, settings.highlights.look, runtime.e2e, () => useStore.setState({ filming: 'on' }))
  else if (!near && film) dropFilm()
  if (!film) {
    const next = armed && left > 0 ? 'soon' : 'off'
    if (get().filming !== next) useStore.setState({ filming: next })
  }
}

function dropFilm(): void {
  film?.cancel()
  film = null
}

/** A rep counted (before the new count reaches the store). */
export function filmHit(): void {
  film?.hit()
}

/** The set is over: takes the footage out of the camera's hands before the screen changes. */
export function endFilm(): Promise<Footage | null> {
  const f = film
  film = null
  useStore.setState({ filming: 'off' })
  return f ? f.finish().catch(() => null) : Promise.resolve(null)
}

/** Keeps the footage of a finished set. A skipped set, or one with no footage, leaves nothing. */
export async function keepFilm(footage: Promise<Footage | null>, set: ActiveSession): Promise<void> {
  const f = await footage
  if (!f || set.move.override !== null || set.move.cameraCounted < 1) return
  const at = Date.now()
  const clip: HighlightClip = {
    id: String(at), at, sessionId: set.id, exerciseId: set.move.exerciseId, reps: set.move.cameraCounted,
    result: set.match?.result ?? null, flawless: isFlawless(set.move), hits: f.hits.slice(-20), seconds: f.seconds, focus: f.focus
  }
  if (await api().highlightsAdd(f.bytes, clip)) await refreshHighlights()
}

// ---------------------------------------------------------------- making the video

/** Never while a game is open or a set is due or under way. Without the coach LevelUp can't tell, so it waits for you to be here. */
function quiet(): boolean {
  const { coach, active, screen, settings } = get()
  if (settings.highlights.enabled !== true || (active !== null && active.phase !== 'ready')) return false
  if (['setup', 'move', 'alarm', 'flex', 'diagnostics', 'boot', 'onboarding', 'setdone'].includes(screen)) return false
  if (!coach || !coach.enabled) return document.hasFocus()
  return coach.mode !== 'game' && !coach.ringing && coach.ringsAt === null
}

let making: AbortController | null = null
const tries = new Map<string, number>()

/** Makes the oldest video that's due, if this is a good moment. */
export async function makeDueVideo(): Promise<void> {
  if (making || !quiet() || !get().highlights) return
  const due = duePeriods(get().highlights!.clips, get().highlights!.made, Date.now()).find((p) => (tries.get(p.key) ?? 0) < MAX_TRIES)
  if (!due) return
  const outcome = await makeVideo(due, false)
  if (outcome === 'failed') tries.set(due.key, (tries.get(due.key) ?? 0) + 1)
  if (outcome !== 'stopped') void makeDueVideo()
}

/** The week or month under way, as far as it goes. The real video still comes when it's over. */
export function makeSoFar(kind: 'week' | 'month'): Promise<Outcome> {
  return makeVideo(periodAt(kind, Date.now()), true)
}

type Outcome = 'made' | 'failed' | 'stopped'

async function makeVideo(period: Period, soFar: boolean): Promise<Outcome> {
  if (making) return 'stopped'
  const abort = (making = new AbortController())
  useStore.setState({ makingVideo: { key: period.key, progress: 0 } })
  const urls: string[] = []
  try {
    const { highlights, history, settings } = get()
    const picks = pickClips((highlights?.clips ?? []).filter((c) => inPeriod(period, c.at)), MAX_CLIPS[period.kind])
    const loaded = (await Promise.all(picks.map(async (clip) => {
      const video = await loadClip(clip, urls).catch(() => null)
      return video ? [{ clip, video }] : []
    }))).flat()
    if (loaded.length === 0) return 'failed'
    const cut = cutHighlights(loaded.map((l) => l.clip))
    const videos = loaded.map((l) => l.video)
    await Promise.all(cut.shots.map((s, i) => seek(videos[i]!, Math.max(0, s.from))))
    await loadCardFonts()
    const story = highlightStory(history as SessionRecord[], period, Date.now(), settings.dailyQuota)
    const assets = prepareHighlight(story, cut, videos)
    const canvas = Object.assign(document.createElement('canvas'), { width: HL_W, height: HL_H })
    const ctx = canvas.getContext('2d')
    if (!ctx) return 'failed'
    const n = cut.shots.length
    // LevelUp's own rep sounds, climbing from set to set the way they climb through one. Never the user's own sound files:
    // those may not be theirs to publish.
    const reps = await Promise.all(cut.shots.map((_, i) => renderCue('rep', repNote(i + 1, n), heatOf(i + 1, n, 0))))
    const finish = await renderCue('done', repNote(1, 2), 0)
    if (abort.signal.aborted) return 'stopped'
    let shown = 0
    const out = await recordRecap(canvas, (t) => { runVideos(assets, t); drawHighlightFrame(ctx, assets, t) }, highlightCues(cut), {
      sound: true, seconds: cut.seconds, signal: abort.signal,
      extra: (ac, bus, at) => {
        cut.shots.forEach((s, i) => ring(ac, bus, reps[i]!, at + s.hitAt, 0.32))
        ring(ac, bus, finish, at + cut.at.verdict + 0.5, 0.3)
      },
      onProgress: (s) => {
        if (s - shown < 0.5) return
        shown = s
        // A game opened, or a set is due: stop at once and try again later.
        if (!soFar && !quiet()) abort.abort()
        useStore.setState({ makingVideo: { key: period.key, progress: s / cut.seconds } })
      }
    })
    const next = await api().highlightsFinish(new Uint8Array(await out.blob.arrayBuffer()), { key: period.key, title: story.title, range: story.range, caption: story.caption, soFar })
    if (!next) return 'failed'
    useStore.setState({ highlights: next, freshVideo: next.videos[0]?.id ?? null })
    return 'made'
  } catch (e) {
    if (abort.signal.aborted) return 'stopped'
    api().log('highlights.failed', { key: period.key, message: e instanceof Error ? e.message.slice(0, 200) : 'unknown' })
    return 'failed'
  } finally {
    urls.forEach((u) => URL.revokeObjectURL(u))
    making = null
    useStore.setState({ makingVideo: null })
  }
}

function ring(ac: AudioContext, out: AudioNode, buffer: AudioBuffer, at: number, level: number): void {
  const src = ac.createBufferSource()
  const g = ac.createGain()
  src.buffer = buffer
  g.gain.value = level / Math.max(0.01, loudest(buffer.getChannelData(0), buffer.sampleRate))
  src.connect(g).connect(out)
  src.start(at)
}

export function videoBlob(bytes: Uint8Array): Blob {
  const mp4 = String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp'
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mp4 ? 'video/mp4' : 'video/webm' })
}

function once(el: HTMLVideoElement, event: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`clip: no ${event}`)), ms)
    el.addEventListener(event, () => { clearTimeout(timer); resolve() }, { once: true })
    el.addEventListener('error', () => { clearTimeout(timer); reject(new Error('clip: unreadable')) }, { once: true })
  })
}

async function loadClip(clip: HighlightClip, urls: string[]): Promise<HTMLVideoElement> {
  const bytes = await api().highlightsRead(clip.id)
  if (!bytes) throw new Error('clip: gone')
  const v = document.createElement('video')
  v.muted = true
  v.preload = 'auto'
  const url = URL.createObjectURL(videoBlob(bytes))
  urls.push(url)
  const ready = once(v, 'loadeddata', 8000)
  v.src = url
  await ready
  return v
}

async function seek(v: HTMLVideoElement, t: number): Promise<void> {
  if (t < 0.03) return
  const there = once(v, 'seeked', 5000)
  v.currentTime = t
  await there.catch(() => { /* it plays from wherever it is */ })
}

// ---------------------------------------------------------------- start-up

export async function startHighlights(): Promise<void> {
  await refreshHighlights()
  useStore.subscribe((s, prev) => {
    if (s.screen !== prev.screen || s.active !== prev.active || s.settings !== prev.settings || s.highlights !== prev.highlights) syncFilm()
    if (s.screen !== prev.screen && s.screen === 'lobby') window.setTimeout(() => void makeDueVideo(), 3000)
  })
  window.setInterval(() => void makeDueVideo(), CHECK_MS)
  window.setTimeout(() => void makeDueVideo(), get().runtime.e2e ? 500 : 60_000)
}
