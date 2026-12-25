import { useEffect, useRef, useState } from 'react'
import { periodAt } from '@readyup/session'
import type { HighlightVideo } from '@shared/ipc'
import * as C from '../state/controller'
import { makeSoFar, refreshHighlights, videoBlob } from '../state/highlights'
import { useStore } from '../state/store'
import { Kbd, Sheet } from './kit'

export function setHighlights(patch: { enabled?: boolean; look?: 'camera' | 'bones' }): void {
  const s = useStore.getState().settings.highlights
  void C.updateSettings({ highlights: { ...s, ...patch } }).then(refreshHighlights)
}

/** Home: the one-time offer after a first set, a video being made, or one that's ready. Never the biggest thing. */
export function HighlightsBanner({ onWatch }: { onWatch: () => void }): React.JSX.Element | null {
  const h = useStore((s) => s.settings.highlights)
  const view = useStore((s) => s.highlights)
  const sets = useStore((s) => s.history.length)
  const fresh = useStore((s) => s.freshVideo)
  const making = useStore((s) => s.makingVideo)
  const video = view?.videos.find((v) => v.id === fresh)
  if (making && !video) {
    return (
      <div className="flex-banner" role="status" data-testid="highlights-making">
        <span><b>Cutting your highlight video</b> {Math.round(making.progress * 100)}%. Carry on, it's done in under a minute.</span>
      </div>
    )
  }
  if (video) {
    return (
      <div className="flex-banner highlights-offer" role="status" data-testid="highlights-ready">
        <span><b>Your {video.title} video is ready</b> {video.range}, cut from your own sets.</span>
        <span className="row tight">
          <button className="btn small" onClick={onWatch}>Watch it <Kbd>V</Kbd></button>
          <button className="btn ghost small" onClick={() => useStore.setState({ freshVideo: null })}>Later</button>
        </span>
      </div>
    )
  }
  if (h.enabled !== null || !view?.available || sets === 0) return null
  return (
    <div className="flex-banner highlights-offer" role="group" aria-label="Highlight videos" data-testid="highlights-offer">
      <span><b>Want a video of your week?</b> LevelUp films the last reps of each set and cuts them into one video every week and month. It all stays on this PC.</span>
      <span className="row tight">
        <button className="btn small" onClick={() => { setHighlights({ enabled: true }); C.toast('Highlight videos are on. The next set you finish is in.') }} data-testid="highlights-yes">Turn on</button>
        <button className="btn ghost small" onClick={() => setHighlights({ enabled: false })}>No thanks</button>
      </span>
    </div>
  )
}

/** The switch and what gets filmed. Shared by Settings and the videos sheet, so both always say the same. */
export function HighlightsSwitch(): React.JSX.Element {
  const h = useStore((s) => s.settings.highlights)
  const view = useStore((s) => s.highlights)
  const off = view?.available === false
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={h.enabled === true} disabled={off} onChange={(e) => setHighlights({ enabled: e.target.checked })} data-testid="highlights-setting" />
        Film the last reps of each set and make a video every week and month
      </label>
      {off && <p className="fine warn">This PC can't encrypt the clips, so LevelUp won't film.</p>}
      {h.enabled === true && (
        <fieldset className="radios pills">
          <legend className="field-label">Show</legend>
          {([['camera', 'Me and my bones'], ['bones', 'Only my bones']] as const).map(([v, label]) => (
            <label key={v} className="radio"><input type="radio" name="highlight-look" checked={h.look === v} onChange={() => setHighlights({ look: v })} /> {label}</label>
          ))}
        </fieldset>
      )}
    </>
  )
}

const nice = (t: number): string => new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

/** Everything highlight: watch the videos, see what's waiting, make one now. */
export function HighlightsSheet({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const on = useStore((s) => s.settings.highlights.enabled === true)
  const view = useStore((s) => s.highlights)
  const making = useStore((s) => s.makingVideo)
  const fresh = useStore((s) => s.freshVideo)
  const reduced = useStore((s) => s.reducedMotion)
  const [picked, setPicked] = useState<string | null>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const mainRef = useRef<HTMLButtonElement>(null)
  const videos = view?.videos ?? []
  const video: HighlightVideo | undefined = videos.find((v) => v.id === picked) ?? videos[0]
  const id = open ? video?.id : undefined
  const week = periodAt('week', C.now())
  const waiting = (view?.clips ?? []).filter((c) => c.at >= week.start).length

  useEffect(() => {
    if (open) { setStatus(''); setPicked(null); void refreshHighlights() }
  }, [open])
  // Opening the sheet counts as having seen the new one.
  useEffect(() => {
    if (open && fresh) useStore.setState({ freshVideo: null })
  }, [open, fresh])
  useEffect(() => {
    if (!id) return
    let url: string | null = null
    let live = true
    void window.readyup.highlightsVideo(id).then((bytes) => {
      if (!live || !bytes) return
      url = URL.createObjectURL(videoBlob(bytes))
      setSrc(url)
    })
    return () => { live = false; setSrc(null); if (url) URL.revokeObjectURL(url) }
  }, [id])

  const make = async (): Promise<void> => {
    setStatus('')
    const outcome = await makeSoFar('week')
    setPicked(null)
    setStatus(outcome === 'made' ? 'Done. The full one still comes when the week is over.' : "That didn't work. Try again in a moment.")
  }
  const show = async (): Promise<void> => {
    if (video) setStatus(await window.readyup.highlightsReveal(video.id) ? `In your Videos folder, under LevelUp: ${video.file}` : 'That file was moved or deleted.')
  }

  return (
    <Sheet open={open} wide title="Highlight videos" onClose={onClose}
      actions={<>
        <button className="btn ghost" onClick={onClose}>Close</button>
        {on && waiting > 0 && <button className={video ? 'btn' : 'btn gold'} disabled={making !== null} onClick={() => void make()} data-testid="highlights-make">Make this week's so far</button>}
        {video && <button className="btn gold" onClick={() => void show()} data-autofocus ref={mainRef} data-testid="highlights-reveal">Show the file</button>}
      </>}>
      <div className={video ? 'recap-layout' : undefined}>
        {video && (
          <div className="recap-stage">
            {src
              ? <video className="recap-preview" key={src} src={src} controls loop playsInline autoPlay={!reduced} data-testid="highlights-video" aria-label={`${video.title} highlight video, ${video.range}`} />
              : <div className="recap-preview" aria-busy="true" />}
          </div>
        )}
        <div className="recap-side">
          {video && <>
            <p className="eyebrow">{video.range}{video.soFar ? ' · so far' : ''}</p>
            <p className="recap-verdict">{video.title}</p>
            <p className="fine recap-caption">{video.caption}</p>
            <div className="highlights-copy"><button className="btn small" onClick={() => void window.readyup.copyText(video.caption).then(() => setStatus('Caption copied.'))}>Copy caption</button></div>
          </>}
          {videos.length > 1 && (
            <label className="field">
              <span className="field-label">Your videos</span>
              <select value={video?.id} onChange={(e) => setPicked(e.target.value)}>
                {videos.map((v) => <option key={v.id} value={v.id}>{v.title} · {v.range}{v.soFar ? ' (so far)' : ''}</option>)}
              </select>
            </label>
          )}
          <HighlightsSwitch />
          {on && <p data-testid="highlights-next">{waiting === 0 ? 'Nothing filmed this week yet. Finish a set and it\'s in.' : `${waiting} set${waiting === 1 ? '' : 's'} filmed this week.`} Next video: {nice(week.end)}.</p>}
          {making && (
            <div className="recap-progress">
              <progress max={1} value={making.progress} aria-label="Making the video" />
              <span>Cutting your video. It takes as long as it plays.</span>
            </div>
          )}
          <p className="fine">Clips are encrypted on this PC and deleted once their videos are made. Nothing is uploaded and no sound is recorded.</p>
          <p className="fine share-status" role="status" aria-live="polite" data-testid="highlights-status">{status}</p>
        </div>
      </div>
    </Sheet>
  )
}
