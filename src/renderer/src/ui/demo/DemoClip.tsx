import { useEffect, useRef, useState } from 'react'
import { beatAt, clipFor, stillOf, type ClipId, type DemoChoices } from './clips'
import { DEMO_H, DEMO_W, drawClip } from './draw-clips'

/**
 * A short looping demo with its instructions underneath. Each instruction fills as its part plays; pick one to jump
 * there. With reduced motion nothing plays by itself: every instruction shows its own still, and Play is there if wanted.
 */
export function DemoClip({ id, choices, label, reduced }: { id: ClipId; choices: DemoChoices; /** What the demo shows, for screen readers. */ label: string; reduced: boolean }): React.JSX.Element {
  const clip = clipFor(id, choices)
  const canvas = useRef<HTMLCanvasElement>(null)
  const fills = useRef<Array<HTMLSpanElement | null>>([])
  const time = useRef(0)
  const [playing, setPlaying] = useState(!reduced)
  const [beat, setBeat] = useState(0)
  const latest = useRef({ clip, choices })
  latest.current = { clip, choices }

  const paint = useRef(() => {})
  paint.current = () => {
    const c = canvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || !c.width) return
    const { clip: now, choices: d } = latest.current
    const t = time.current
    drawClip(ctx, id, t, d, c.width)
    setBeat(beatAt(now, t))
    now.beats.forEach((b, i) => {
      const end = now.beats[i + 1]?.at ?? now.seconds
      const el = fills.current[i]
      if (el) el.style.transform = `scaleX(${Math.min(1, Math.max(0, (t - b.at) / (end - b.at)))})`
    })
  }

  // A new pick changes the story: tell it from the start.
  const story = `${id}|${choices.exerciseId}|${clip.seconds}|${clip.beats.map((b) => `${b.at}${b.label}`).join('|')}`
  useEffect(() => {
    setPlaying(!reduced)
    // A still opens on the last part, where the point of the demo is on screen.
    time.current = reduced ? stillOf(latest.current.clip, latest.current.clip.beats.length - 1) : 0
    paint.current()
  }, [story, reduced])

  // Sharp at any size and on any display.
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const fit = (): void => {
      c.width = Math.round(c.clientWidth * devicePixelRatio)
      c.height = Math.round((c.width * DEMO_H) / DEMO_W)
      paint.current()
    }
    const seen = new ResizeObserver(fit)
    seen.observe(c)
    // The bundled fonts may still be loading on the very first screen.
    void Promise.all(['700 20px "Chakra Petch"', '600 13px "IBM Plex Mono"', '500 13px "IBM Plex Mono"'].map((f) => document.fonts.load(f))).then(() => paint.current())
    return () => seen.disconnect()
  }, [])

  useEffect(() => {
    if (!playing) return
    let raf = 0
    let before: number | null = null
    const step = (at: number): void => {
      // A hidden window stops the frames; don't jump ahead when it comes back.
      const dt = before === null ? 0 : Math.min(0.1, (at - before) / 1000)
      before = at
      time.current = (time.current + dt) % latest.current.clip.seconds
      paint.current()
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  const jump = (i: number): void => {
    time.current = playing ? clip.beats[i]!.at : stillOf(clip, i)
    paint.current()
  }
  return (
    <figure className="demo" data-testid="demo" data-clip={id} data-playing={playing}>
      <div className="demo-screen">
        <canvas ref={canvas} role="img" aria-label={`Demo, ${clip.seconds} seconds. ${label}`} />
        <button className="demo-play" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause the demo' : 'Play the demo'}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">{playing ? <path d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z" /> : <path d="M3.5 1.5 14 8 3.5 14.5z" />}</svg>
        </button>
      </div>
      <ol className="demo-beats">
        {clip.beats.map((b, i) => (
          <li key={i}>
            <button className={beat === i ? 'on' : ''} aria-current={beat === i ? 'step' : undefined} onClick={() => jump(i)}>
              <span className="demo-bar" aria-hidden="true"><span ref={(el) => { fills.current[i] = el }} /></span>
              <span className="demo-n" aria-hidden="true">{i + 1}</span>{b.label}
            </button>
          </li>
        ))}
      </ol>
    </figure>
  )
}
