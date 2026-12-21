import { useEffect, useId, useRef, useState } from 'react'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Kbd } from './kit'

/** How long Q (or the button) has to be held to quit while a game is open. */
export const QUIT_HOLD_MS = 3000

/**
 * Quitting while a game is open (cv, 2026-12-21: "make closing the application harder if the user is on a video game").
 * Keeping LevelUp is the big, focused choice (Enter or Esc). Quitting anyway is a 3-second hold on Q or the button,
 * so it can't happen by reflex. With no game open, LevelUp quits without asking.
 */
export function QuitGuard(): React.JSX.Element {
  const game = useStore((s) => s.quitGuard)
  const reduced = useStore((s) => s.reducedMotion)
  const keepRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [held, setHeld] = useState(0)
  const since = useRef<number | null>(null)
  const raf = useRef(0)

  const stop = (): void => {
    since.current = null
    cancelAnimationFrame(raf.current)
    setHeld(0)
  }
  const start = (): void => {
    if (since.current !== null) return
    since.current = performance.now()
    const step = (): void => {
      if (since.current === null) return
      const t = performance.now() - since.current
      setHeld(Math.min(1, t / QUIT_HOLD_MS))
      if (t >= QUIT_HOLD_MS) {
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
    if (game && !d.open) d.showModal()
    if (!game && d.open) d.close()
  }, [game])

  useEffect(() => {
    if (!game) return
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
  }, [game])

  const left = Math.ceil((QUIT_HOLD_MS * (1 - held)) / 1000)
  return (
    <dialog ref={dialogRef} className="sheet" aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); stop(); C.keepRunning() }}>
      {game && (
        <>
          <h2 id={titleId}>{game} is still open</h2>
          <div className="sheet-body">
            <p>LevelUp is watching for the end of your match so it can call your set. Quit now and this game goes unwatched.</p>
            <p id="quit-hold-note" className="fine">To quit anyway, hold <span className="mono">Q</span> for 3 seconds.{reduced ? '' : ' The button fills while you hold.'}</p>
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
