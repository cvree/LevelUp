import { useEffect, useRef } from 'react'
import type { UpdateView } from '@shared/ipc'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Kbd, Sheet } from './kit'

/** Asks once, on Home, whether LevelUp may keep itself up to date. Enter says yes. Nothing is checked before a yes. */
export function UpdateAsk(): React.JSX.Element {
  const update = useStore((s) => s.update)
  const settings = useStore((s) => s.settings)
  const active = useStore((s) => s.active)
  const yesRef = useRef<HTMLButtonElement>(null)
  const answered = useRef(false)
  const open = update !== null && update.status.kind === 'off' && settings.autoUpdate === null && settings.onboarded && active === null
  useEffect(() => {
    if (open) yesRef.current?.focus()
  }, [open])
  // Esc counts as Not now. The dialog also reports closing after an answer, which must not overwrite it.
  const answer = (yes: boolean): void => {
    if (answered.current) return
    answered.current = true
    window.readyup.log('update.answered', { yes })
    void C.updateSettings({ autoUpdate: yes })
  }
  return (
    <Sheet open={open} title="Keep LevelUp up to date?" onClose={() => answer(false)}
      actions={<>
        <button className="btn ghost" onClick={() => answer(false)} data-testid="update-no">Not now</button>
        <button className="btn gold" onClick={() => answer(true)} data-testid="update-yes" ref={yesRef}>Yes, keep it updated <Kbd>Enter</Kbd></button>
      </>}>
      <p>New versions install by themselves at a quiet moment, while LevelUp waits in the tray. Your settings, fighter and history stay.</p>
      <p className="fine">To do that, LevelUp asks GitHub, where it's published, every few hours whether there's a new version. It sends nothing about you, your sets or your camera. You can change this any time in Settings.</p>
    </Sheet>
  )
}

/** Home, once an update has downloaded: one calm line and a Restart button. Never the biggest thing on screen. */
export function UpdateBanner(): React.JSX.Element | null {
  const update = useStore((s) => s.update)
  if (update?.status.kind !== 'ready') return null
  return (
    <div className="flex-banner update-banner" role="status" data-testid="update-banner">
      <span><b>LevelUp {update.status.version} is ready</b> It installs by itself next time LevelUp is in the tray.</span>
      <button className="btn ghost small" onClick={() => void window.readyup.updateRestart()} data-testid="update-restart">Restart now</button>
    </div>
  )
}

export function updateLine(v: UpdateView, on: boolean, now: number): string {
  const s = v.status
  switch (s.kind) {
    case 'unsupported': return `Version ${v.current}. Updates come with the installed app (this copy runs from source).`
    case 'off': return on ? `Version ${v.current}.` : `Version ${v.current}. Updates are off: get new versions from the download page.`
    case 'checking': return `Version ${v.current}. Checking for a new version…`
    case 'downloading': return `Downloading LevelUp ${s.version}… ${s.percent}%`
    case 'ready': return `LevelUp ${s.version} is downloaded. It installs next time LevelUp is in the tray, or restart now.`
    case 'error': return `Version ${v.current}. ${s.message}`
    case 'idle': return v.checkedAt === null ? `Version ${v.current}. First check in a moment.` : `Version ${v.current} is the newest. Checked ${ago(now - v.checkedAt)}.`
  }
}

function ago(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return `${h} hour${h === 1 ? '' : 's'} ago`
}

/** Settings → Updates. */
export function UpdateSettings(): React.JSX.Element {
  const update = useStore((s) => s.update)
  const settings = useStore((s) => s.settings)
  const on = settings.autoUpdate === true
  const supported = update !== null && update.status.kind !== 'unsupported'
  const busy = update?.status.kind === 'checking' || update?.status.kind === 'downloading'
  return (
    <div className="set-group" aria-labelledby="set-updates">
      <h2 id="set-updates" className="h2">Updates</h2>
      {supported && (
        <label className="check">
          <input type="checkbox" checked={on} data-testid="autoupdate" onChange={(e) => void C.updateSettings({ autoUpdate: e.target.checked })} />
          Keep LevelUp up to date by itself
        </label>
      )}
      {update && <p className="fine" role="status" data-testid="update-status">{updateLine(update, on, C.now())}</p>}
      {supported && on && (
        <div className="row tight">
          {update?.status.kind === 'ready'
            ? <button className="btn gold" onClick={() => void window.readyup.updateRestart()}>Restart now</button>
            : <button className="btn" disabled={busy} onClick={() => void window.readyup.updateCheck()} data-testid="update-check">Check now</button>}
        </div>
      )}
      <p className="fine">Only after you say yes. LevelUp asks GitHub Releases (github.com) whether there's a newer version and downloads it from there. Nothing about you is sent, and it checks the download before installing. It never installs during a ready check, a match or an alarm.</p>
    </div>
  )
}
