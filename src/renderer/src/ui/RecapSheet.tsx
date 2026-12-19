import { useEffect, useMemo, useRef, useState } from 'react'
import { RECAP_H, RECAP_SECONDS, RECAP_W, recapCues, weeklyRecap } from '@readyup/session'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Kbd, Sheet } from './kit'
import { loadCardFonts } from './share-card'
import { POSTER_T, drawRecapFrame, prepareRecap, type RecapAssets } from './recap-clip'
import { extensionFor, formatLabel, pickRecapMime, recordRecap, type RecordedClip } from './recap-record'

type Phase = 'preview' | 'recording' | 'done' | 'error'

/**
 * The weekly recap clip: a 10-second vertical video of your week for TikTok, Shorts and Reels, made on this PC.
 * Preview loops silently (a still under reduced motion), one key records it with its soundtrack, then save it.
 * Text and the fighter only, never the camera. Nothing is uploaded.
 */
export function RecapSheet({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const history = useStore((s) => s.history)
  const quota = useStore((s) => s.settings.dailyQuota)
  const reduced = useStore((s) => s.reducedMotion)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mainRef = useRef<HTMLButtonElement>(null)
  const assetsRef = useRef<RecapAssets | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [ready, setReady] = useState(false)
  const [phase, setPhase] = useState<Phase>('preview')
  const [seconds, setSeconds] = useState(0)
  const [sound, setSound] = useState(true)
  const [clip, setClip] = useState<(RecordedClip & { url: string }) | null>(null)
  const [status, setStatus] = useState('')
  const [saved, setSaved] = useState(false)
  const recap = useMemo(() => (open ? weeklyRecap(history, C.now(), quota) : null), [open, history, quota])

  // Paint the expensive layers once, then loop the preview (or show the still under reduced motion).
  useEffect(() => {
    if (!open || !recap) return
    let live = true
    let raf = 0
    setReady(false)
    setPhase('preview')
    setStatus('')
    setSaved(false)
    void loadCardFonts().then(() => {
      const canvas = canvasRef.current
      if (!live || !canvas) return
      canvas.width = RECAP_W
      canvas.height = RECAP_H
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const assets = prepareRecap(recap)
      assetsRef.current = assets
      setReady(true)
      if (reduced) { drawRecapFrame(ctx, assets, POSTER_T); return }
      const t0 = performance.now()
      const loop = (): void => {
        if (!live) return
        if (!abortRef.current) drawRecapFrame(ctx, assets, ((performance.now() - t0) / 1000) % RECAP_SECONDS)
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    })
    return () => { live = false; cancelAnimationFrame(raf); abortRef.current?.abort() }
  }, [open, recap, reduced])

  // Drop the finished clip from memory when the sheet closes.
  useEffect(() => {
    if (open) return
    setClip((c) => { if (c) URL.revokeObjectURL(c.url); return null })
  }, [open])

  useEffect(() => {
    if (ready) mainRef.current?.focus()
  }, [ready, phase])

  const make = async (): Promise<void> => {
    const assets = assetsRef.current
    if (!assets || !recap) return
    if (!pickRecapMime()) { setPhase('error'); setStatus("This PC can't record video right now. The share card still works."); return }
    // Under reduced motion the animation renders off screen; the still stays put.
    const target = reduced ? Object.assign(document.createElement('canvas'), { width: RECAP_W, height: RECAP_H }) : canvasRef.current
    const ctx = target?.getContext('2d')
    if (!target || !ctx) return
    const abort = new AbortController()
    abortRef.current = abort
    setPhase('recording')
    setStatus('')
    setSeconds(0)
    setSaved(false)
    setClip((c) => { if (c) URL.revokeObjectURL(c.url); return null })
    try {
      const out = await recordRecap(target, (t) => drawRecapFrame(ctx, assets, t), recapCues(recap), { sound, signal: abort.signal, onProgress: setSeconds })
      setClip({ ...out, url: URL.createObjectURL(out.blob) })
      setPhase('done')
      window.readyup.log('recap.made', { ext: extensionFor(out.mime), format: formatLabel(out.mime), bytes: out.blob.size, arc: recap.arc })
    } catch (e) {
      if (abort.signal.aborted) { setPhase('preview'); return }
      setPhase('error')
      setStatus(e instanceof Error && e.message === 'no-recorder' ? "This PC can't record video right now. The share card still works." : 'Recording stopped early. Try again.')
    } finally {
      abortRef.current = null
    }
  }

  const save = async (): Promise<void> => {
    if (!clip || !recap) return
    const res = await window.readyup.saveRecapClip(new Uint8Array(await clip.blob.arrayBuffer()), recap.week)
    if (res.ok) { setStatus(`Saved to ${res.path}`); setSaved(true) }
    else if (res.reason === 'error') setStatus(res.message ?? "Couldn't save that one.")
  }
  const copyCaption = async (): Promise<void> => {
    if (!recap) return
    setStatus((await window.readyup.copyText(recap.caption)) ? 'Caption copied. Paste it when you post.' : "Couldn't copy the caption.")
  }

  const describe = recap
    ? `Week ${recap.week} recap: ${recap.reps} camera-counted reps, ${recap.stats.map((s) => `${s.label} ${s.value}`).join(', ')}. ${recap.verdict.tag}: ${recap.verdict.line}`
    : 'Weekly recap'

  return (
    <Sheet open={open} title="Weekly recap" onClose={() => { abortRef.current?.abort(); onClose() }} wide
      actions={<>
        <button className="btn ghost" onClick={() => { abortRef.current?.abort(); onClose() }}>Close</button>
        {phase === 'recording' && <button className="btn" onClick={() => abortRef.current?.abort()} ref={mainRef}>Stop</button>}
        {phase === 'done' && <>
          <button className="btn ghost" onClick={() => void make()} data-testid="recap-again">Make it again</button>
          <button className="btn" onClick={() => void copyCaption()} data-testid="recap-caption">Copy caption</button>
          {saved && <button className="btn" onClick={() => void window.readyup.revealRecapClip()} data-testid="recap-reveal">Show in folder</button>}
          <button className="btn gold" onClick={() => void save()} data-testid="recap-save" ref={mainRef}>Save video <Kbd>Enter</Kbd></button>
        </>}
        {(phase === 'preview' || phase === 'error') &&
          <button className="btn gold" disabled={!ready} onClick={() => void make()} data-testid="recap-make" ref={mainRef}>Make my clip <Kbd>Enter</Kbd></button>}
      </>}>
      <div className="recap-layout">
        <div className="recap-stage">
          <canvas ref={canvasRef} className="recap-preview" data-testid="recap-canvas" data-arc={recap?.arc} hidden={phase === 'done'}
            role="img" aria-label={describe} />
          {phase === 'done' && clip && (
            <video className="recap-preview" src={clip.url} controls loop playsInline muted={!reduced} autoPlay={!reduced} data-testid="recap-video" aria-label={describe} />
          )}
        </div>
        <div className="recap-side">
          {recap && <>
            <p className="eyebrow">Week {recap.week} · {recap.range}</p>
            <p className="recap-verdict">{recap.verdict.tag}</p>
            <p>{recap.reps} camera-counted reps · {recap.stats.map((s) => `${s.value} ${s.label.toLowerCase()}`).join(' · ')}</p>
          </>}
          {phase === 'recording' && (
            <div className="recap-progress" role="status" aria-live="polite">
              <progress max={RECAP_SECONDS} value={seconds} aria-label="Recording" />
              <span>Recording, {Math.floor(seconds)} of {RECAP_SECONDS} s{reduced ? '. The preview stays still; the video keeps its motion.' : ''}</span>
            </div>
          )}
          {phase !== 'recording' && phase !== 'done' && (
            <label className="check">
              <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} data-testid="recap-sound" />
              Beat and sound effects in the clip
            </label>
          )}
          {phase === 'done' && clip && <p className="fine">10 s, 1080×1920, {formatLabel(clip.mime)}, {(clip.blob.size / 1_048_576).toFixed(1)} MB. Ready for TikTok, Shorts and Reels.</p>}
          {recap && <p className="fine recap-caption" data-testid="recap-caption-text">{recap.caption}</p>}
          <p className="fine">Text and your fighter only, never your camera. Made on this PC; nothing is uploaded.</p>
          <p className="fine share-status" role="status" aria-live="polite" data-testid="recap-status">{status}</p>
        </div>
      </div>
    </Sheet>
  )
}
