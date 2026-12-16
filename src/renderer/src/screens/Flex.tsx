import { useCallback, useEffect, useRef, useState } from 'react'
import { fighterState, formatClock, type FlexStatus } from '@readyup/session'
import type { FlexEntryView } from '@shared/ipc'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Kbd, Sheet, Shell, useKeys } from '../ui/kit'

/**
 * Flex check: a BeReal-style daily body photo. Opt-in, one a day at a surprise time, two minutes to take it.
 * Photos are encrypted on this PC and shown only here. Nothing is uploaded, ever.
 */
export function Flex(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const flex = useStore((s) => s.flex)
  const [mode, setMode] = useState<'home' | 'camera'>('home')
  const [now, setNow] = useState(() => C.now())
  useEffect(() => {
    const id = setInterval(() => setNow(C.now()), 1000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (settings.flexCheck.enabled) void C.refreshFlex()
  }, [settings.flexCheck.enabled])

  if (!settings.flexCheck.enabled) return <Shell title="Flex check"><FlexIntro /></Shell>
  if (!flex) return <Shell title="Flex check"><p className="lead">Loading…</p></Shell>
  const status = C.flexNow(now, settings.flexCheck.salt, flex.taken)

  return (
    <Shell title="Flex check">
      <section className="flex-page">
        {mode === 'camera'
          ? <FlexCamera status={status} onDone={() => setMode('home')} />
          : <>
              <FlexHeader status={status} available={flex.available} onTake={() => setMode('camera')} />
              <FlexTimeline />
            </>}
      </section>
    </Shell>
  )
}

function FlexIntro(): React.JSX.Element {
  const flex = useStore((s) => s.flex)
  useEffect(() => { void C.refreshFlex() }, [])
  const unavailable = flex && !flex.available
  const turnOn = async (): Promise<void> => {
    const salt = crypto.getRandomValues(new Uint32Array(1))[0]! & 0x7fffffff
    await C.updateSettings({ flexCheck: { enabled: true, salt } })
    await C.refreshFlex()
  }
  return (
    <section className="flex-page flex-intro">
      <p className="eyebrow">New · off until you turn it on</p>
      <h1>Flex check</h1>
      <p className="lead">Once a day, at a surprise time, LevelUp pings you. You get two minutes to snap one honest photo: no posing, no filters. Over weeks it becomes a timeline of the body behind the reps, next to your fighter.</p>
      <ul className="flex-promises">
        <li><b>Stays on this PC.</b> Never uploaded, never shared unless you export one yourself.</li>
        <li><b>Encrypted.</b> Locked with a key that Windows protects for your account; the files aren't viewable as pictures.</li>
        <li><b>One click to delete.</b> One photo, or all of them, any time.</li>
      </ul>
      {unavailable
        ? <p className="flex-warn" role="alert">This PC can't protect the encryption key, so flex check stays off here.</p>
        : <div className="row"><button className="btn gold big" onClick={() => void turnOn()} data-testid="flex-enable">Turn on flex check</button></div>}
    </section>
  )
}

function FlexHeader({ status, available, onTake }: { status: FlexStatus; available: boolean; onTake: () => void }): React.JSX.Element {
  const canTake = available && (status.phase === 'open' || status.phase === 'late')
  useKeys({ Enter: () => { if (canTake) onTake() } })
  const head: Record<FlexStatus['phase'], [string, string]> = {
    waiting: ['Waiting for the ping', "Today's flex check comes at a surprise time. Keep doing the reps."],
    open: [`Flex check is open · ${formatClock(status.remainingMs)}`, 'Two minutes. Stand back, natural light, no posing.'],
    late: ['You missed the window', "Take it anyway. It'll be marked late, and it still counts for your timeline."],
    done: ['Done for today', 'See you at tomorrow’s surprise time.']
  }
  const [title, line] = head[status.phase]
  return (
    <header className={`flex-head ${status.phase}`}>
      <div>
        <p className="eyebrow">Flex check</p>
        <h1 data-testid="flex-phase" data-phase={status.phase}>{title}</h1>
        <p className="lead">{line}</p>
        {!available && <p className="flex-warn" role="alert">This PC can't protect the encryption key right now, so new photos can't be saved.</p>}
      </div>
      {canTake && <button className="btn gold big" onClick={onTake} data-testid="flex-take">Open the camera <Kbd>Enter</Kbd></button>}
    </header>
  )
}

const MAX_W = 720

/** Live camera → 3-2-1 → one still → keep or retake. The stream stops the moment this view closes. */
function FlexCamera({ status, onDone }: { status: FlexStatus; onDone: () => void }): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const reduced = useStore((s) => s.reducedMotion)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState<number | null>(null)
  const [shot, setShot] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    const deviceId = settings.camera?.deviceId
    navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { deviceId: { exact: deviceId }, width: 1280, height: 720 } : { width: 1280, height: 720 } })
      .catch(() => navigator.mediaDevices.getUserMedia({ audio: false, video: true }))
      .then((stream) => {
        if (!live) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play() }
      })
      .catch(() => setError("The camera didn't start. Check that no other app is using it."))
    return () => {
      live = false
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [settings.camera?.deviceId])

  const capture = useCallback((): void => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const w = Math.min(MAX_W, v.videoWidth)
    const h = Math.round((w * v.videoHeight) / v.videoWidth)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    if (!ctx) return
    if (settings.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1) }
    ctx.drawImage(v, 0, 0, w, h)
    setShot(c.toDataURL('image/jpeg', 0.86))
  }, [settings.mirror])

  const snap = (): void => {
    if (count !== null || shot) return
    setCount(3)
  }
  useEffect(() => {
    if (count === null) return
    if (count === 0) { setCount(null); capture(); return }
    const id = setTimeout(() => setCount(count - 1), 700)
    return () => clearTimeout(id)
  }, [count, capture])

  const keep = async (): Promise<void> => {
    if (!shot || saving) return
    setSaving(true)
    const res = await window.readyup.flexSave(shot)
    setSaving(false)
    if (res.ok) {
      await C.refreshFlex()
      C.toast(res.entry.late ? 'Saved, marked late. Encrypted on this PC.' : 'Saved. Encrypted on this PC.')
      onDone()
    } else {
      const why = { off: 'Flex check is off.', unavailable: "This PC can't encrypt it, so it wasn't saved.", done_today: "You've already done today's flex check.", not_yet: "Today's window hasn't opened yet. Wait for the ping.", invalid: "That photo didn't come through. Try again.", error: "Couldn't save it. Try again." }
      C.toast(why[res.reason], 'error')
    }
  }

  useKeys({
    Enter: () => (shot ? void keep() : snap()),
    r: () => { if (shot) setShot(null) },
    Escape: () => onDone()
  })

  return (
    <div className="flex-cam">
      <div className="flex-cam-top">
        <h1>{shot ? 'Keep this one?' : 'Show the fighter who did the reps'}</h1>
        {status.phase === 'open' && <span className="flex-timer" data-testid="flex-timer">{formatClock(status.remainingMs)}</span>}
        {status.phase === 'late' && <span className="flex-timer late">late</span>}
      </div>
      <div className={`flex-stage ${reduced ? 'calm' : ''}`}>
        <video ref={videoRef} muted playsInline className={settings.mirror ? 'mirror' : ''} hidden={Boolean(shot)} aria-label="Camera preview" />
        {shot && <img src={shot} alt="Your flex check photo" data-testid="flex-shot" />}
        {count !== null && count > 0 && <div className="flex-count" key={count} aria-live="assertive">{count}</div>}
        {!shot && <div className="flex-guide" aria-hidden="true" />}
        {error && <p className="flex-warn" role="alert">{error}</p>}
      </div>
      <div className="row">
        {shot
          ? <>
              <button className="btn gold big" onClick={() => void keep()} disabled={saving} data-testid="flex-keep">Keep it <Kbd>Enter</Kbd></button>
              <button className="btn ghost" onClick={() => setShot(null)}>Retake <Kbd>R</Kbd></button>
            </>
          : <button className="btn gold big" onClick={snap} disabled={Boolean(error) || count !== null} data-testid="flex-snap">Snap <Kbd>Enter</Kbd></button>}
        <button className="btn ghost" onClick={onDone}>Cancel <Kbd>Esc</Kbd></button>
      </div>
      <p className="fine">Saved encrypted on this PC only. The camera turns off as soon as you leave this view.</p>
    </div>
  )
}

function FlexTimeline(): React.JSX.Element {
  const [entries, setEntries] = useState<FlexEntryView[] | null>(null)
  const [confirmAll, setConfirmAll] = useState(false)
  const taken = useStore((s) => s.flex?.taken.length ?? 0)
  useEffect(() => {
    void window.readyup.flexList().then((r) => setEntries(r.entries))
  }, [taken])

  const removeOne = async (id: string): Promise<void> => {
    await window.readyup.flexDelete(id)
    await C.refreshFlex()
  }
  const removeAll = async (): Promise<void> => {
    await window.readyup.flexDeleteAll()
    setConfirmAll(false)
    await C.refreshFlex()
    C.toast('Every flex check photo is deleted.')
  }

  if (!entries) return <p className="fine">Loading your timeline…</p>
  return (
    <section className="flex-timeline" aria-label="Your flex check timeline">
      <div className="flex-tl-head">
        <h2>Timeline <span className="fine">{entries.length === 1 ? '1 photo' : `${entries.length} photos`}</span></h2>
        <div className="row">
          {entries.length > 0 && <button className="btn ghost small" onClick={() => setConfirmAll(true)} data-testid="flex-delete-all">Delete all</button>}
          <button className="btn ghost small" onClick={() => C.go('settings')}>Flex check settings</button>
        </div>
      </div>
      {entries.length === 0
        ? <p className="fine">Your first flex check shows up here. Compare week one with week ten.</p>
        : <ol className="flex-grid">{entries.map((e) => <FlexCard key={e.id} entry={e} onDelete={() => void removeOne(e.id)} />)}</ol>}
      <Sheet open={confirmAll} title="Delete every flex check photo?" onClose={() => setConfirmAll(false)}
        actions={<>
          <button className="btn ghost" onClick={() => setConfirmAll(false)}>Keep them</button>
          <button className="btn danger" onClick={() => void removeAll()} data-testid="flex-delete-all-confirm">Delete all photos</button>
        </>}>
        <p>This removes all {entries.length} photos and their key from this PC. It can't be undone.</p>
      </Sheet>
    </section>
  )
}

function FlexCard({ entry, onDelete }: { entry: FlexEntryView; onDelete: () => void }): React.JSX.Element {
  const history = useStore((s) => s.history)
  const [src, setSrc] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  useEffect(() => {
    let live = true
    void window.readyup.flexRead(entry.id).then((d) => { if (live) setSrc(d) })
    return () => { live = false }
  }, [entry.id])
  const lvl = fighterState(history.filter((r) => r.completedAt <= entry.takenAt), entry.takenAt).level
  const d = new Date(entry.takenAt)
  const date = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  return (
    <li className="flex-card" data-testid="flex-card">
      <div className="flex-photo">{src ? <img src={src} alt={`Flex check, ${date}`} /> : <span className="fine">Unlocking…</span>}</div>
      <div className="flex-meta">
        <span><b>{date}</b>{entry.late && <em className="flex-late">late</em>}</span>
        <span className="fine">Fighter LV {lvl}</span>
      </div>
      <button className={`btn ghost small ${sure ? 'danger' : ''}`} onClick={() => (sure ? onDelete() : setSure(true))} onBlur={() => setSure(false)}>
        {sure ? 'Really delete?' : 'Delete'}
      </button>
    </li>
  )
}
