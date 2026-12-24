import type { UpdateView } from '@shared/ipc'
import * as C from '../state/controller'
import { useStore } from '../state/store'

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
    case 'store': return `Version ${v.current}. The Microsoft Store keeps LevelUp up to date.`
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
  // The Store copy is updated by the Store: no switch, no Check now.
  const supported = update !== null && update.status.kind !== 'unsupported' && update.status.kind !== 'store'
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
      {update?.status.kind !== 'store' && <p className="fine">LevelUp asks GitHub Releases (github.com) whether there's a newer version and downloads it from there. Nothing about you is sent, and it checks the download before installing. It never installs during a ready check, a match or an alarm.</p>}
    </div>
  )
}

/**
 * Settings → Games: start with Windows. One switch for both installs. The Microsoft Store package starts through its
 * manifest startup task, so there "off" means the startup launch leaves at once (src/main/distribution.ts), and Windows
 * Settings → Apps → Startup can stop it altogether.
 */
export function StartWithWindows(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const store = useStore((s) => s.runtime.distribution === 'store')
  return (
    <>
      <label className="check"><input type="checkbox" checked={settings.autoStart} onChange={(e) => void C.updateSettings({ autoStart: e.target.checked })} data-testid="autostart" /> Start LevelUp hidden when I sign in to Windows. No window opens: it waits in the tray by the clock and notices when you play.</label>
      {store && (
        <div className="row tight" data-testid="autostart-store">
          <p className="fine">Windows also lists LevelUp under Apps, then Startup. Switching it off there stops it completely.</p>
          <button className="btn ghost small" onClick={() => void window.readyup.openStartupSettings()} data-testid="autostart-open">Open startup settings</button>
        </div>
      )}
    </>
  )
}
