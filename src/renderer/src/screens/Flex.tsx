import { useCallback, useEffect, useRef, useState } from 'react'
import { FLEX_WINDOW_MS, fighterState, flexShot, formatClock, type FlexPlan, type FlexShot, type FlexSlot } from '@readyup/session'
import type { FlexEntryView } from '@shared/ipc'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Kbd, Shell, useKeys } from '../ui/kit'

/**
 * Flex check: one honest body photo a day, a specific shot, asked for during a ready check (before or after the set).
 * Opt-in. Photos are encrypted on this PC and shown only here. Nothing is uploaded, ever.
 */
export function Flex(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const flex = useStore((s) => s.flex)
  const prompt = useStore((s) => s.flexPrompt)
  const [mode, setMode] = useState<'home' | 'camera'>('home')
  useEffect(() => {
    if (settings.flexCheck.enabled) void C.refreshFlex()
  }, [settings.flexCheck.enabled])

  if (!settings.flexCheck.enabled) return <Shell title="Flex check"><FlexIntro /></Shell>
  const plan = flex ? C.flexToday() : null
  if (!flex || (flex.available && !plan)) return <Shell title="Flex check"><p className="lead">Loading…</p></Shell>

  return (
    <Shell title="Flex check">
      <section className="flex-page">
        {prompt && plan
          ? <FlexCamera shot={plan.shot} slot={prompt.slot} openedAt={prompt.openedAt} onDone={C.flexPromptDone} />
          : mode === 'camera' && plan
            ? <FlexCamera shot={plan.shot} slot={null} openedAt={null} onDone={() => setMode('home')} />
            : <>
                <FlexHeader plan={plan} available={flex.available} onTake={() => setMode('camera')} />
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
      <p className="lead">Once a day, LevelUp asks for one specific shot: a face check, a bicep check, a side check. It comes up during a ready check, just before your set or just after it, and you get two minutes. Over weeks it becomes a timeline of the body behind the reps, next to your fighter.</p>
      <ul className="flex-promises">
        <li><b>Stays on this PC.</b> Never uploaded, never shared unless you export one yourself.</li>
        <li><b>Encrypted.</b> Locked with a key that Windows protects for your account; the files aren't viewable as pictures.</li>
        <li><b>Yours to delete.</b> Any photo, any time. Deleting all of them lives in Settings.</li>
      </ul>
      {unavailable
        ? <p className="flex-warn" role="alert">This PC can't protect the encryption key, so flex check stays off here.</p>
        : <div className="row"><button className="btn gold big" onClick={() => void turnOn()} data-testid="flex-enable">Turn on flex check</button></div>}
    </section>
  )
}

function FlexHeader({ plan, available, onTake }: { plan: FlexPlan | null; available: boolean; onTake: () => void }): React.JSX.Element {
  const canTake = available && plan !== null && !plan.done
  useKeys({ Enter: () => { if (canTake) onTake() } })
  const [title, line] = !plan
    ? ['Flex check', '']
    : plan.done
      ? ['Done for today', 'Tomorrow asks for a different shot.']
      : [`Today: ${plan.shot.name}`, 'It comes up during your next ready check, just before the set or just after it.']
  return (
    <header className={`flex-head ${plan?.done ? 'done' : 'due'}`}>
      <div>
        <p className="eyebrow">Flex check</p>
        <h1 data-testid="flex-phase" data-phase={plan?.done ? 'done' : 'due'}>{title}</h1>
        {line && <p className="lead">{line}</p>}
        {!available && <p className="flex-warn" role="alert">This PC can't protect the encryption key right now, so new photos can't be saved.</p>}
      </div>
      {canTake && <button className="btn ghost" onClick={onTake} data-testid="flex-take">Take it now, marked late <Kbd>Enter</Kbd></button>}
    </header>
  )
}

const MAX_W = 720

/**
 * Live camera → 3-2-1 → one still → keep or retake. The stream stops the moment this view closes.
 * `slot`/`openedAt`: set when a ready check stopped for it; two minutes from then counts as on time.
 */
function FlexCamera({ shot: ask, slot, openedAt, onDone }: { shot: FlexShot; slot: FlexSlot | null; openedAt: number | null; onDone: () => void }): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const reduced = useStore((s) => s.reducedMotion)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState<number | null>(null)
  const [shot, setShot] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (openedAt === null) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [openedAt])
  const remainingMs = openedAt === null ? 0 : Math.max(0, openedAt + FLEX_WINDOW_MS - now)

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
    const late = openedAt === null || Date.now() > openedAt + FLEX_WINDOW_MS
    const res = await window.readyup.flexSave(shot, late)
    setSaving(false)
    if (res.ok) {
      await C.refreshFlex()
      onDone()
      C.toast(res.entry.late ? `${ask.name} saved, marked late. Encrypted on this PC.` : `${ask.name} saved. Encrypted on this PC.`)
    } else {
      const why = { off: 'Flex check is off.', unavailable: "This PC can't encrypt it, so it wasn't saved.", done_today: "You've already done today's flex check.", invalid: "That photo didn't come through. Try again.", error: "Couldn't save it. Try again." }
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
        <div>
          <p className="eyebrow">{slot === 'before' ? 'Flex check · before your set' : slot === 'after' ? 'Flex check · set done' : 'Flex check'}</p>
          <h1 data-testid="flex-ask">{shot ? 'Keep this one?' : ask.name}</h1>
          <p className="lead">{ask.cue}</p>
        </div>
        {openedAt !== null && (remainingMs > 0
          ? <span className="flex-timer" data-testid="flex-timer">{formatClock(remainingMs)}</span>
          : <span className="flex-timer late">late</span>)}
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
        <button className="btn ghost" onClick={onDone} data-testid="flex-cancel">{slot ? 'Not now' : 'Cancel'} <Kbd>Esc</Kbd></button>
      </div>
      <p className="fine">{slot ? 'Not now carries on with your ready check; it asks again on your next set today. ' : ''}Saved encrypted on this PC only. The camera turns off as soon as you leave this view.</p>
    </div>
  )
}

function FlexTimeline(): React.JSX.Element {
  const [entries, setEntries] = useState<FlexEntryView[] | null>(null)
  const taken = useStore((s) => s.flex?.taken.length ?? 0)
  useEffect(() => {
    void window.readyup.flexList().then((r) => setEntries(r.entries))
  }, [taken])

  const removeOne = async (id: string): Promise<void> => {
    await window.readyup.flexDelete(id)
    await C.refreshFlex()
  }

  if (!entries) return <p className="fine">Loading your timeline…</p>
  return (
    <section className="flex-timeline" aria-label="Your flex check timeline">
      <div className="flex-tl-head">
        <h2>Timeline <span className="fine">{entries.length === 1 ? '1 photo' : `${entries.length} photos`}</span></h2>
        <button className="btn ghost small" onClick={() => C.goSettings('camera')}>Flex check settings</button>
      </div>
      {entries.length === 0
        ? <p className="fine">Your first flex check shows up here. Compare week one with week ten.</p>
        : <ol className="flex-grid">{entries.map((e) => <FlexCard key={e.id} entry={e} onDelete={() => void removeOne(e.id)} />)}</ol>}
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
  const shotName = flexShot(entry.shot ?? undefined)?.name ?? null
  return (
    <li className="flex-card" data-testid="flex-card">
      <div className="flex-photo">{src ? <img src={src} alt={`Flex check, ${date}`} /> : <span className="fine">Unlocking…</span>}</div>
      <div className="flex-meta">
        <span><b>{date}</b>{entry.late && <em className="flex-late">late</em>}</span>
        <span className="fine">{shotName && <><span data-testid="flex-card-shot">{shotName}</span> · </>}LV {lvl}</span>
      </div>
      <button className={`btn ghost small ${sure ? 'danger' : ''}`} onClick={() => (sure ? onDelete() : setSure(true))} onBlur={() => setSure(false)}>
        {sure ? 'Really delete?' : 'Delete'}
      </button>
    </li>
  )
}
