import { useEffect, useMemo, useRef, useState } from 'react'
import { shareCardFor } from '@readyup/session'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Sheet } from './kit'
import { cardDataUrl, drawShareCard, loadCardFonts } from './share-card'

/**
 * Make a share card: preview, copy to the clipboard (paste straight into Discord) or save a PNG.
 * Nothing is uploaded. The card holds text and the fighter only, never a camera frame.
 */
export function ShareCardSheet({ open, onClose, sessionId }: { open: boolean; onClose: () => void; sessionId?: string }): React.JSX.Element {
  const history = useStore((s) => s.history)
  const quota = useStore((s) => s.settings.dailyQuota)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const copyRef = useRef<HTMLButtonElement>(null)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState('')
  const card = useMemo(() => (open ? shareCardFor(history, C.now(), quota, sessionId) : null), [open, history, quota, sessionId])

  useEffect(() => {
    if (!open || !card) return
    let live = true
    setReady(false)
    setStatus('')
    void loadCardFonts().then(() => {
      if (!live || !canvasRef.current) return
      drawShareCard(canvasRef.current, card)
      setReady(true)
    })
    return () => { live = false }
  }, [open, card])

  // Once the card is drawn, the main action takes focus (Enter copies it).
  useEffect(() => {
    if (ready) copyRef.current?.focus()
  }, [ready])

  const copy = async (): Promise<void> => {
    if (!canvasRef.current) return
    const ok = await window.readyup.copyShareCard(cardDataUrl(canvasRef.current))
    setStatus(ok ? 'Copied. Paste it into Discord or anywhere else.' : "Couldn't copy that one. Try Save PNG instead.")
  }
  const save = async (): Promise<void> => {
    if (!canvasRef.current || !card) return
    const res = await window.readyup.saveShareCard(cardDataUrl(canvasRef.current), card.kind)
    if (res.ok) setStatus(`Saved to ${res.path}`)
    else if (res.reason === 'error') setStatus(res.message ?? "Couldn't save that one.")
  }

  return (
    <Sheet open={open} title="Share card" onClose={onClose} wide
      actions={<>
        <button className="btn ghost" onClick={onClose}>Close</button>
        <button className="btn" disabled={!ready} onClick={() => void save()} data-testid="share-save">Save PNG</button>
        <button className="btn gold" disabled={!ready} onClick={() => void copy()} data-testid="share-copy" ref={copyRef}>Copy image</button>
      </>}>
      <canvas ref={canvasRef} className="share-preview" data-testid="share-canvas" data-kind={card?.kind}
        role="img" aria-label={card ? `${card.kicker}: ${card.tag}, ${card.badge.label} ${card.badge.value}. ${card.line}` : 'Share card'} />
      <p className="fine">Text and your fighter only, never your camera. Nothing is uploaded; you choose where it goes.</p>
      <p className="fine share-status" role="status" aria-live="polite" data-testid="share-status">{status}</p>
    </Sheet>
  )
}
