import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EXERCISE_LIST, HoldToStart, exerciseById, setupReady } from '@readyup/exercise'
import { FILM_LAST_REPS, SR, cleanStreak, isQuickSet, moveTotal } from '@readyup/session'
import { CameraService, cameraDisplayName } from '../camera/CameraService'
import { engine, type FrameView } from '../engine/engine'
import { useApp } from '../engine/store'
import * as C from '../state/controller'
import { heatOf } from '../state/cues'
import { play, warmSounds } from '../state/sound'
import { callRep, endBuildup, warmVoice } from '../state/voice'
import { useStore } from '../state/store'
import { BonesSmoother, containRect, drawPose } from '../ui/draw'
import { Beta, Kbd, ReadyCheck, Sheet, Shell, useKeys } from '../ui/kit'
import { slotsFor } from './common'
import { CameraPicker, PhoneHelp } from './PhoneCamera'

// ---------------------------------------------------------------- shared camera view

/** What the Move screen shows on top of the picture, big enough to read from across the room. */
export interface CameraHud {
  count: number
  target: number
  unit: string
  hint: string
  /** Clean reps in a row, carried over from earlier sets. */
  clean: number
  /** 0 to 4: the glow grows with the sound. */
  heat: number
  /** You're deep enough right now: come back up and it counts. */
  deep: boolean
}

const PHONE_ID = CameraService.PHONE_ID
const FLASH_MS = 650
const HANDS_FREE_MS = 2000
/** A clean streak shows from here: two in a row isn't a streak. */
const CLEAN_FROM = 3

/**
 * Live camera with the skeleton overlay, a status line and quick controls (switch camera, mirror,
 * fill the window). The camera runs only while this is on screen.
 */
export function CameraView({ ghost, onSkip, hud, frameOk, overlay, debug = false, bare = false }: {
  /** Just the picture and the bones: no controls and no keys (the alarm has its own). */
  bare?: boolean
  ghost?: string
  /** Developer view: also draws joints predicted outside the picture. */
  debug?: boolean
  onSkip?: () => void
  hud?: CameraHud
  /** Camera setup: corner marks that turn green when every check passes. */
  frameOk?: boolean
  overlay?: ReactNode
}): React.JSX.Element {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const mirror = useApp((s) => s.mirror)
  const source = useApp((s) => s.source)
  const deviceCount = useApp((s) => s.devices.length)
  const lastEvent = useApp((s) => s.repLog[0])
  const sound = useStore((s) => s.settings.sfx.on)
  const voice = useStore((s) => s.settings.voice)
  const [expanded, setExpanded] = useState(false)
  const [flash, setFlash] = useState<'counted' | 'missed' | null>(null)
  const mirrorRef = useRef(mirror)
  mirrorRef.current = mirror
  const debugRef = useRef(debug)
  debugRef.current = debug
  const live = source === 'live'
  const canSwitch = live && deviceCount > 1

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    void engine.attach(video)
    return () => engine.detach(video)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const box = boxRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !box || !ctx) return
    let last: FrameView | null = null
    let alpha = 1
    let queued = false
    const bones = new BonesSmoother()
    const paint = (): void => {
      queued = false
      const dpr = window.devicePixelRatio || 1
      const { width, height } = box.getBoundingClientRect()
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (last) {
        ctx.globalAlpha = alpha
        drawPose(ctx, last, containRect(width, height, last.frame.width, last.frame.height), mirrorRef.current && last.source === 'live', dpr, debugRef.current)
        ctx.globalAlpha = 1
      }
    }
    const unsub = engine.subscribe((v) => {
      // The counter's steadied pose, smoothed for the eye (see BonesSmoother).
      if (last && last.source !== v.source) bones.reset()
      const shown = bones.next(v)
      alpha = shown.alpha
      last = { ...v, frame: { ...v.frame, landmarks: shown.landmarks } }
      if (!queued) {
        queued = true
        requestAnimationFrame(paint)
      }
    })
    const ro = new ResizeObserver(paint)
    ro.observe(box)
    return () => {
      unsub()
      ro.disconnect()
    }
  }, [])

  // A pulse around the picture for every rep: green when it counted, amber when it didn't.
  const seenEvent = useRef(lastEvent)
  useEffect(() => {
    if (!lastEvent || lastEvent === seenEvent.current) return
    seenEvent.current = lastEvent
    const counted = lastEvent.outcome === 'counted'
    setFlash(counted ? 'counted' : 'missed')
    if (hud) callRep(lastEvent, engine.tally.total, hud.target, engine.counter.exercise, { voice, sound }, useStore.getState().active?.move.clean?.tail)
    const id = window.setTimeout(() => setFlash(null), FLASH_MS)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to new rep events only
  }, [lastEvent])

  // While the camera fills the window, the page behind it must not scroll or show a scrollbar.
  useEffect(() => {
    if (!expanded) return
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = before
    }
  }, [expanded])

  const toggleExpanded = (): void => setExpanded((v) => !v)
  const toggleMirror = (): void => void engine.setMirror(!useApp.getState().mirror)
  const switchCamera = (): void => void engine.cycleCamera()
  const [phoneHelp, setPhoneHelp] = useState(false)
  const onPhone = useApp((s) => s.camera.deviceId === PHONE_ID)
  const phoneConnected = useApp((s) => s.phoneConnected)
  // The phone is one key away from every camera screen: switch to it when it's streaming, otherwise show the code.
  const usePhone = (): void => (phoneConnected ? void engine.selectCamera(PHONE_ID) : setPhoneHelp(true))
  useKeys(bare ? {} : {
    ...(live && !onPhone ? { p: usePhone, P: usePhone } : {}),
    f: toggleExpanded, F: toggleExpanded,
    ...(live ? { m: toggleMirror, M: toggleMirror } : {}),
    ...(canSwitch ? { c: switchCamera, C: switchCamera } : {}),
    ...(expanded ? { Escape: () => setExpanded(false) } : {})
  })

  return (
    <div className={`camview ${expanded ? 'expanded' : ''}`} ref={boxRef} data-flash={flash ?? undefined} data-expanded={expanded} data-heat={hud?.heat}>
      <video ref={videoRef} className={`camview-video ${mirror ? 'mirrored' : ''}`} hidden={!live} playsInline muted aria-label="Camera preview" />
      {ghost && <Ghost kind={ghost} />}
      <canvas ref={canvasRef} className="camview-overlay" aria-hidden="true" />
      {frameOk !== undefined && <div className="cam-frame" data-ok={frameOk} aria-hidden="true"><i /><i /><i /><i /></div>}
      <div className="cam-top">
        <div className="cam-marks">
          {live ? <CameraStatus /> : <span className="tag sim-tag">Simulated input</span>}
          {hud && <FilmingMark />}
        </div>
        {!bare && <div className="cam-tools" role="group" aria-label="Camera controls">
          {canSwitch && (
            <button className="camtool" onClick={switchCamera} aria-label="Switch camera" title="Switch camera (C)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v10H4z" /><path d="M9.5 12.5a2.5 2.5 0 0 1 4.6-1.3M14.5 13.5a2.5 2.5 0 0 1-4.6 1.3" /><path d="M14.3 9.6v1.8h-1.8M9.7 16.4v-1.8h1.8" /></svg>
            </button>
          )}
          {live && !onPhone && (
            <button className="camtool" onClick={usePhone} aria-label="Use your phone as a camera" title="Use your phone as a camera (P)" data-testid="camtool-phone">
              <PhoneIcon />
            </button>
          )}
          {live && (
            <button className="camtool" onClick={toggleMirror} aria-label="Mirror preview" aria-pressed={mirror} title="Mirror preview (M)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18" strokeDasharray="2 3" /><path d="M9 7 4 17h5zM15 7l5 10h-5z" /></svg>
            </button>
          )}
          <button className="camtool" onClick={toggleExpanded} aria-label="Fill the window with the camera" aria-pressed={expanded} title={expanded ? 'Back to normal size (F or Esc)' : 'Fill the window (F)'}>
            {expanded
              ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>
              : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>}
          </button>
        </div>}
      </div>
      {hud && <Hud hud={hud} showHint={expanded} />}
      {overlay}
      {live && <CameraStateCard onSkip={onSkip} onPhone={() => setPhoneHelp(true)} />}
      <PhoneHelp open={phoneHelp} onClose={() => setPhoneHelp(false)} />
    </div>
  )
}

/** Always on the picture while a set is filmed for the highlight video, and before, so it's never a surprise. */
function FilmingMark(): React.JSX.Element | null {
  const filming = useStore((s) => s.filming)
  if (filming === 'off') return null
  return <div className="film-mark" data-testid="filming" data-on={filming === 'on'}><span aria-hidden="true" />{filming === 'on' ? 'Filming' : `Films the last ${FILM_LAST_REPS}`}</div>
}

/** One line that says whether the camera and the tracker are doing their job right now. */
function CameraStatus(): React.JSX.Element | null {
  const camera = useApp((s) => s.camera)
  const model = useApp((s) => s.model.status)
  const tracking = useApp((s) => s.snapshot?.tracking ?? null)
  const fps = useApp((s) => s.perf.fps)
  if (camera.status !== 'live') return <span />
  const state = model !== 'ready' ? 'wait' : tracking === 'ok' ? 'ok' : tracking === 'holding' ? 'wait' : 'none'
  const word = model !== 'ready' ? 'Warming up' : tracking === 'ok' ? 'Tracking you' : tracking === 'holding' ? 'Finding you' : 'Can\'t see you yet'
  const slow = fps !== null && fps < 15
  return (
    <div className="cam-status" data-testid="cam-status" data-tracking={state}>
      <span className="cam-dot" aria-hidden="true" />
      <strong>{word}</strong>
      <span className="cam-meta">{cameraDisplayName(camera.label)}{camera.width && camera.height ? ` · ${camera.width}×${camera.height}` : ''}</span>
      {fps !== null && model === 'ready' && <span className={`cam-meta ${slow ? 'slow' : ''}`}>{Math.round(fps)} fps{slow ? ' · slow' : ''}</span>}
    </div>
  )
}

/** The count on top of the picture. Decorative for assistive tech: the side panel says the same. */
function Hud({ hud, showHint }: { hud: CameraHud; showHint: boolean }): React.JSX.Element {
  const r = 44
  const len = 2 * Math.PI * r
  const done = Math.max(0, Math.min(1, hud.target ? hud.count / hud.target : 0))
  return (
    <div className="cam-hud" data-deep={hud.deep} data-last={hud.target - hud.count === 1 && hud.target > 2} aria-hidden="true">
      <div className="hud-count">
        <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r={r} className="hud-track" /><circle cx="50" cy="50" r={r} className="hud-arc" strokeDasharray={len} strokeDashoffset={len * (1 - done)} transform="rotate(-90 50 50)" /></svg>
        {hud.count > 0 && <i className="hud-ring" key={`ring-${hud.count}`} />}
        <span className="hud-n" key={hud.count}>{hud.count}</span>
      </div>
      <div className="hud-text">
        <span className="hud-of">of {hud.target} {hud.unit}</span>
        {hud.clean >= CLEAN_FROM && <span className="hud-clean" key={hud.clean} data-testid="hud-clean">{hud.clean} clean</span>}
        {showHint && <span className="hud-hint">{hud.hint}</span>}
      </div>
    </div>
  )
}

/** A dashed outline showing roughly where to be. Drawn level, never mirrored text. */
function Ghost({ kind }: { kind: string }): React.JSX.Element {
  const view = exerciseById(kind)
  const path = view.id === 'squat'
    ? 'M70 18 L70 46 L66 70 L74 92 M70 30 L54 38'
    : view.id === 'sit_up'
      ? 'M28 86 L58 86 L74 70 L86 90 M58 86 L36 74'
      : view.id === 'knee_push_up'
        ? 'M26 62 L60 72 L76 88 L94 78 M26 62 L26 88'
        : 'M22 60 L64 68 L100 82 M22 60 L22 88'
  return (
    <svg className="cam-ghost" viewBox="0 0 120 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="3 6" />
      <circle cx={view.id === 'squat' ? 70 : view.id === 'sit_up' ? 30 : 14} cy={view.id === 'squat' ? 10 : view.id === 'sit_up' ? 74 : 56} r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 4" />
    </svg>
  )
}

/** A phone standing on its side, for the phone camera. */
function PhoneIcon(): React.JSX.Element {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="10" rx="2" /><circle cx="17.5" cy="12" r="1.6" /><path d="M6 10v4" /></svg>
}

function CameraStateCard({ onSkip, onPhone }: { onSkip?: (() => void) | undefined; onPhone: () => void }): React.JSX.Element | null {
  const camera = useApp((s) => s.camera)
  const model = useApp((s) => s.model)
  const skipBtn = onSkip ? <button className="btn" onClick={onSkip}>Skip this set</button> : null
  const phoneBtn = camera.deviceId !== PHONE_ID ? <button className="btn" onClick={onPhone}>Use your phone instead</button> : null
  if (camera.status === 'live' && model.status === 'loading') {
    return (
      <div className="camcard" role="status"><h3>Warming up the tracker…</h3><p>Loading the pose model on this computer. It doesn't need the internet.</p><div className="loadbar"><i /></div></div>
    )
  }
  if (camera.status === 'live' && model.status === 'error') {
    return (
      <div className="camcard" role="alert"><h3>The tracker couldn't start</h3><p>{model.error}</p>
        <div className="row"><button className="btn primary" onClick={() => void engine.setModel(model.variant)}>Try again</button>{skipBtn}</div></div>
    )
  }
  switch (camera.status) {
    case 'live':
    case 'idle':
      return null
    case 'starting':
      return <div className="camcard" role="status"><h3>Starting your camera…</h3></div>
    case 'permission_denied':
      return (
        <div className="camcard" role="alert" data-state="permission-denied">
          <h3>LevelUp needs your camera to count reps</h3>
          <p>{camera.message}</p>
          <div className="row">
            <button className="btn primary" onClick={() => void window.readyup.openCameraSettings()}>Open camera settings</button>
            <button className="btn" onClick={() => void engine.retryCamera()}>Try again</button>
            {phoneBtn}
            {skipBtn}
          </div>
        </div>
      )
    case 'disconnected':
      return (
        <div className="camcard" role="alert" data-state="disconnected">
          <h3>Paused at {useApp.getState().total}</h3>
          <p>{camera.message}</p>
          <div className="row"><button className="btn primary" onClick={() => void engine.retryCamera()}>Reconnect</button>{phoneBtn}{skipBtn}</div>
        </div>
      )
    default:
      return (
        <div className="camcard" role="alert" data-state={camera.status}>
          <h3>{camera.status === 'not_found' ? 'No camera found' : camera.status === 'stalled' ? 'The camera stopped' : 'The camera couldn\'t start'}</h3>
          <p>{camera.message}</p>
          <div className="row">
            <button className="btn primary" onClick={() => void engine.retryCamera()}>Try again</button>
            {camera.status === 'blocked_or_busy' && <button className="btn" onClick={() => void window.readyup.openCameraSettings()}>Open camera settings</button>}
            {phoneBtn}
            {skipBtn}
          </div>
        </div>
      )
  }
}

// ---------------------------------------------------------------- camera setup

export function CameraSetup(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const returnTo = useStore((s) => s.returnTo)
  const active = useStore((s) => s.active)
  const checks = useApp((s) => s.setup)
  const camera = useApp((s) => s.camera)
  const mirror = useApp((s) => s.mirror)
  const phoneConnected = useApp((s) => s.phoneConnected)
  const [phoneHelp, setPhoneHelp] = useState(false)
  // Hands-free, always: get into position and hold still; nobody should have to leave a plank to press a button.
  // Touching the screen restarts the countdown (you're adjusting things), it never switches hands-free off.
  const hold = useRef(new HoldToStart(HANDS_FREE_MS))
  const [msLeft, setMsLeft] = useState<number | null>(null)
  const exerciseId = active?.phase === 'move' ? active.move.exerciseId : settings.routine.exerciseId
  const def = exerciseById(exerciseId)
  const allPass = setupReady(checks)
  const leave = (): void => C.go(returnTo ?? 'lobby')
  const startsSet = returnTo === 'move'

  useEffect(() => {
    if (useApp.getState().exerciseId !== exerciseId) engine.setExercise(exerciseId)
  }, [exerciseId])
  useKeys({ Enter: () => (allPass ? void C.setupPassed() : undefined), Escape: leave })
  useEffect(() => {
    let done = false
    const id = window.setInterval(() => {
      const left = hold.current.update(performance.now(), setupReady(useApp.getState().setup))
      setMsLeft(left)
      if (left === 0 && !done) {
        done = true
        void C.setupPassed()
      }
    }, 100)
    return () => window.clearInterval(id)
  }, [])
  const secs = msLeft === null ? null : Math.max(1, Math.ceil(msLeft / 1000))

  return (
    <Shell title="Camera setup">
      <section className="setup" onPointerDown={() => hold.current.reset()}>
        <div className="setup-cam">
          <CameraView
            ghost={exerciseId}
            frameOk={allPass}
            overlay={secs !== null ? <div className="cam-countdown" role="status" data-testid="hold-countdown"><span key={secs}>{secs}</span><small>{startsSet ? 'Hold it. Your set starts by itself.' : 'Hold it. Saving your setup.'}</small></div> : null}
          />
          <p className="fine">Line up roughly with the dashed outline. {def.view === 'side' ? 'Side-on, about 2–3 m away, camera near hip height.' : 'Side-on or at an angle, about 2–3 m away.'}</p>
        </div>
        <div className="setup-side">
          <p className="eyebrow">Let's set up your camera</p>
          <h1 className="h1">For {def.name.toLowerCase()} {def.beta && <Beta />}</h1>
          <ul className="checks" aria-label="Camera checks" aria-live="polite">
            {(checks ?? []).map((c) => (
              <li key={c.id} className={c.pass ? (c.advice ? 'pass advice' : 'pass') : 'hint'}>
                <span className="dot" aria-hidden="true">{c.pass ? '✓' : '!'}</span>
                <span><strong>{c.label}</strong><small>{c.hint}</small></span>
              </li>
            ))}
            {!checks && <li className="hint"><span className="dot" aria-hidden="true">…</span><span><strong>Looking for you</strong><small>{camera.status === 'live' ? 'Step into view.' : 'Starting the camera.'}</small></span></li>}
          </ul>
          <label className="field">
            <span className="field-label">Camera</span>
            <CameraPicker />
          </label>
          {camera.deviceId !== PHONE_ID && (
            <button className="phone-pitch" onClick={() => (phoneConnected ? void engine.selectCamera(PHONE_ID) : setPhoneHelp(true))} data-testid="phone-pitch">
              <PhoneIcon />
              <span><strong>Use your phone as a camera</strong><small>{phoneConnected ? 'Your phone is connected. Switch to it.' : 'Webcam can\'t see the floor? Scan a code, no app. It keeps you upright any way it stands.'}</small></span>
            </button>
          )}
          <label className="check"><input type="checkbox" checked={mirror} onChange={(e) => void engine.setMirror(e.target.checked)} /> Mirror preview</label>
          <p className="fine" data-testid="hands-free">Hands-free: get into position and hold still for {HANDS_FREE_MS / 1000} seconds once the checks are green. {startsSet ? 'Your set starts by itself.' : 'No need to touch anything.'}</p>
          <div className="row stick-bottom">
            <button className="btn primary big" disabled={!allPass} onClick={() => void C.setupPassed()}>I'm set <Kbd>Enter</Kbd></button>
            <button className="btn ghost" onClick={leave}>{returnTo === 'move' ? 'Continue anyway' : 'Back'}</button>
          </div>
        </div>
      </section>
      <PhoneHelp open={phoneHelp} onClose={() => setPhoneHelp(false)} />
    </Shell>
  )
}

// ---------------------------------------------------------------- move

export function Move(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const active = useStore((s) => s.active)
  const history = useStore((s) => s.history)
  const snap = useApp((s) => s.snapshot)
  const hint = useApp((s) => s.hint)
  const th = useApp((s) => s.thresholds)
  const camera = useApp((s) => s.camera)
  const lastEvent = useApp((s) => s.repLog[0])
  const [skipOpen, setSkipOpen] = useState(false)

  // The moment the camera has you, once per set: you hear it from the floor, without looking up.
  const lock = useRef<'none' | 'waiting' | 'locked'>('none')
  const waiting = snap === null || snap.phase === 'waiting'
  useEffect(() => {
    if (lock.current === 'locked') return
    if (waiting) lock.current = 'waiting'
    else {
      if (lock.current === 'waiting') play('locked')
      lock.current = 'locked'
    }
  }, [waiting])
  // Deep enough: a click on the way down, so you know before you push back up that this one can count.
  const phase = snap?.phase ?? 'waiting'
  const lastPhase = useRef(phase)
  useEffect(() => {
    if (phase === 'bottom' && lastPhase.current === 'descending') play('depth')
    lastPhase.current = phase
  }, [phase])
  const target = active?.move.target ?? 0
  useEffect(() => { if (target) warmSounds(target) }, [target])
  useEffect(() => endBuildup, [])

  const voice = settings.voice
  const toggleVoice = (): void => void C.updateSettings({ voice: !voice })
  useKeys({ s: () => setSkipOpen(true), v: toggleVoice })
  useEffect(warmVoice, [])

  if (!active || active.phase !== 'move') return <Shell title="Move"><p className="lead">Loading…</p></Shell>
  const def = exerciseById(active.move.exerciseId)
  const total = moveTotal(active.move)
  const primary = snap?.signals.primary ?? null
  const top = snap?.top ?? th.top
  const depth = primary === null ? 0 : Math.max(0, Math.min(1, (top - primary) / (top - th.bottom)))
  const recent = lastEvent && Date.now() - lastEvent.t < 4000 && lastEvent.outcome !== 'counted' ? lastEvent.message : null
  const clean = cleanStreak(history, active.move.clean).now
  const say = camera.status === 'live' || useApp.getState().source === 'sim' ? (recent ?? hint) : 'Waiting for the camera.'

  return (
    <Shell title={`${total} of ${active.move.target} ${def.copy.unit}`} {...(isQuickSet(active) ? {} : { bar: <ReadyCheck {...slotsFor(settings, active)} size="slim" /> })}>
      <section className="move">
        <div className="move-cam"><CameraView onSkip={() => setSkipOpen(true)} hud={{ count: total, target: active.move.target, unit: def.copy.unit, hint: say, clean, heat: total === 0 ? 0 : heatOf(total, active.move.target, active.move.clean?.tail ?? 0), deep: phase === 'bottom' }} /></div>
        <aside className="move-side" aria-label="Count">
          <div className="move-ex">
            <label className="field inline">
              <span className="field-label">Exercise</span>
              <select value={def.id} onChange={(e) => void C.switchExercise(e.target.value)} aria-describedby="switch-note">
                {EXERCISE_LIST.map((e) => <option key={e.id} value={e.id}>{e.name}{e.beta ? ' (Beta)' : ''}</option>)}
              </select>
            </label>
            {def.beta && <Beta />}
            <span id="switch-note" className="sr-only">Switching exercise starts the count again.</span>
          </div>
          <div className="count" aria-live="polite" aria-atomic="true">
            <span className="count-n" data-testid="move-total">{total}</span>
            <span className="count-of">/ {active.move.target}</span>
            <span className="count-k">{def.copy.unit}</span>
          </div>
          <p className="fine" data-testid="move-breakdown">{active.move.cameraCounted} camera-counted. Only the camera counts.</p>
          <div className="gauge" aria-label={primary === null ? 'Depth: waiting' : `${def.copy.primaryLabel} ${Math.round(primary)} degrees`} role="img">
            <div className="gauge-bar"><i style={{ width: `${depth * 100}%` }} /><b /></div>
            <div className="gauge-lbl"><span>up · {Math.round(top)}°</span><span>{primary === null ? '—' : `${Math.round(primary)}°`}</span><span>{th.bottom}° · depth</span></div>
          </div>
          <p className="say" data-testid="move-hint">{say}</p>
          <div className="row">
            <button className="btn ghost" onClick={() => C.go('setup', 'move')}>Camera setup</button>
            <button className="btn link" onClick={() => setSkipOpen(true)}>Skip this set <Kbd>S</Kbd></button>
          </div>
          <label className="check"><input type="checkbox" checked={voice} onChange={toggleVoice} data-testid="voice-toggle" /> Count out loud <Kbd>V</Kbd></label>
          <p className="fine">On the picture: <Kbd>F</Kbd> fills the window, <Kbd>M</Kbd> mirrors, <Kbd>C</Kbd> switches camera.</p>
        </aside>
      </section>
      <SkipSheet open={skipOpen} onClose={() => setSkipOpen(false)} />
    </Shell>
  )
}

/**
 * The only way past Move without the camera. Nothing to type and no reason to pick: no reps are claimed,
 * it costs gym SR, and with the FPS lock on the game opens capped. cv (2026-12-21): "remove any ability
 * to override ... self input not allowed."
 */
function SkipSheet({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const fps = useStore((s) => s.settings.fpsLock?.overwatch ?? false)
  const inGame = useStore((s) => s.coach?.enabled === true && s.coach.mode === 'game')
  const free = useStore((s) => C.skipIsFree(s.active, s.history))
  return (
    <Sheet
      open={open}
      title="Skip this set?"
      onClose={onClose}
      actions={<>
        <button className="btn primary" onClick={onClose}>Keep going</button>
        <button className="btn" onClick={() => {
          onClose()
          void C.skip()
        }}>Skip set</button>
      </>}
    >
      {free
        ? <p>This one's just to try it out. Leaving now costs nothing.</p>
        : <p>Only the camera counts reps, so a skipped set counts zero. It costs {-SR.skippedSet} SR and ends your win streak.{inGame ? ' The alarm comes back after your next game.' : ''}{fps ? ' Your game opens capped until you finish a set.' : ''}</p>}
      <p className="fine">Camera trouble? Camera setup can switch to your phone over Wi-Fi.</p>
    </Sheet>
  )
}
