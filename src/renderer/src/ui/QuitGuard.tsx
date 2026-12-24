import { useEffect, useId, useRef, useState } from 'react'
import * as C from '../state/controller'
import { play } from '../state/sound'
import { useStore } from '../state/store'
import { Kbd } from './kit'

/** How long Q (or the button) has to be held to quit: a little longer while a game is open. */
const holdSeconds = (game: string | null): number => (game ? 3 : 2)

/**
 * Quitting asks first (cv, 2026-12-24: "when closing / quitting program make it a little harder"). Keeping LevelUp is
 * the big, focused choice (Enter or Esc). Quitting is a hold on Q or the button, so it can't happen by reflex.
 */
export function QuitGuard(): React.JSX.Element {
  const guard = useStore((s) => s.quitGuard)
  const game = guard?.game ?? null
  const seconds = holdSeconds(game)
  const reduced = useStore((s) => s.reducedMotion)
  const keepRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [held, setHeld] = useState(0)
  const since = useRef<number | null>(null)
  const raf = useRef(0)
  const hush = useRef<(() => void) | null>(null)

  const stop = (): void => {
    since.current = null
    hush.current?.()
    hush.current = null
    cancelAnimationFrame(raf.current)
    setHeld(0)
  }
  const start = (): void => {
    if (since.current !== null) return
    since.current = performance.now()
    hush.current = play('hold')
    const step = (): void => {
      if (since.current === null) return
      const t = performance.now() - since.current
      setHeld(Math.min(1, t / (seconds * 1000)))
      if (t >= seconds * 1000) {
        since.current = null
        void C.quitAnyway()
        return
      }
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }

  // Our own modal rather than Sheet: only Esc and the buttons decide. (A dialog's async close event could otherwise
  // dismiss a guard that opened again a moment later.)
  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (guard && !d.open) d.showModal()
    if (!guard && d.open) d.close()
  }, [guard])

  useEffect(() => {
    if (!guard) return
    keepRef.current?.focus()
    const down = (e: KeyboardEvent): void => {
      if (e.key === 'q' || e.key === 'Q') { e.preventDefault(); if (!e.repeat) start() }
    }
    const up = (e: KeyboardEvent): void => { if (e.key === 'q' || e.key === 'Q') stop() }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', stop)
      stop()
    }
  }, [guard])

  const left = Math.ceil(seconds * (1 - held))
  return (
    <dialog ref={dialogRef} className="sheet" aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); stop(); C.keepRunning() }}>
      {guard && (
        <>
          <h2 id={titleId}>{game ? `${game} is still open` : 'Quit LevelUp?'}</h2>
          <div className="sheet-body">
            <p>{game
              ? 'LevelUp is watching for the end of your match so it can call your set. Quit now and this game goes unwatched.'
              : 'It can wait in the tray, out of sight. If you quit, it won\'t notice your games or call your sets until you open it again.'}</p>
            <p id="quit-hold-note" className="fine">To quit anyway, hold <span className="mono">Q</span> for {seconds} seconds.{reduced ? '' : ' The button fills while you hold.'}</p>
          </div>
          <div className="sheet-actions">
            <button
              className="btn ghost small hold"
              data-testid="quit-hold"
              onPointerDown={start}
              onPointerUp={stop}
              onPointerLeave={stop}
              style={{ '--held': held } as React.CSSProperties}
              aria-describedby="quit-hold-note"
            >
              {held > 0 ? `Quitting in ${left} s` : 'Hold to quit anyway'} <Kbd>Q</Kbd>
            </button>
            <button ref={keepRef} className="btn primary" onClick={C.keepRunning} data-testid="quit-keep">Keep LevelUp running <Kbd>Enter</Kbd></button>
          </div>
        </>
      )}
    </dialog>
  )
}
