import { useEffect, useState } from 'react'
import { FLEX_DELETE_ALL_PHRASE, type ChallengeView, type FpsLockView, type PhoneStatus, type TwitchStatusView } from '@shared/ipc'
import { EXERCISE_LIST, exerciseById } from '@readyup/exercise'
import { RANKED_SET_REPS, OW_ROLES, OW_TIERS, ROLE_NAME, TIER_NAME, parseBattleTag } from '@readyup/session'
import * as C from '../state/controller'
import { useStore, type SettingsTab } from '../state/store'
import { HANDS_FREE_CAMERA_MINUTES } from './Alarm'
import { play, startAlarm } from '../state/sound'
import { speak } from '../state/voice'
import { Kbd, Sheet, Shell, Stepper, useKeys } from '../ui/kit'
import { PhoneHelp, QrCode } from './PhoneCamera'
import { GamesEditor } from './Games'
import { HighlightsSwitch } from '../ui/Highlights'
import { refreshHighlights } from '../state/highlights'
import { SoundBoard } from '../ui/SoundBoard'
import { StartWithWindows, UpdateSettings } from '../ui/Updates'

const TABS: ReadonlyArray<readonly [SettingsTab, string]> = [
  ['routine', 'Routine'], ['games', 'Games'], ['alarms', 'Alarms'], ['camera', 'Camera and phone'], ['streaming', 'Streaming'], ['app', 'App and data']
]

/** One short page per subject. Arrow keys move between tabs, like any tab list; 1 to 6 jump from anywhere. */
function SettingsTabs({ tab }: { tab: SettingsTab }): React.JSX.Element {
  const move = (e: React.KeyboardEvent): void => {
    const by = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!by) return
    e.preventDefault()
    const next = TABS[(TABS.findIndex(([id]) => id === tab) + by + TABS.length) % TABS.length]![0]
    useStore.setState({ settingsTab: next })
    document.getElementById(`tab-${next}`)?.focus()
  }
  return (
    <div className="settings-tabs" role="tablist" aria-label="Settings" onKeyDown={move}>
      {TABS.map(([id, label], i) => (
        <button key={id} id={`tab-${id}`} role="tab" aria-selected={tab === id} aria-controls="settings-panel" tabIndex={tab === id ? 0 : -1}
          aria-keyshortcuts={String(i + 1)} onClick={() => useStore.setState({ settingsTab: id })}>
          <span aria-hidden="true">{i + 1}</span>{label}
        </button>
      ))}
    </div>
  )
}

/** The long answer, one click away, so the switches stay easy to scan. */
function More({ label = 'How it works', children }: { label?: string; children: React.ReactNode }): React.JSX.Element {
  return <details className="more"><summary>{label}</summary><div>{children}</div></details>
}

export function Settings(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const [phone, setPhone] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [exported, setExported] = useState<string | null>(null)
  const tab = useStore((s) => s.settingsTab)
  useKeys({
    Escape: () => C.go('lobby'),
    ...Object.fromEntries(TABS.map(([id], i) => [String(i + 1), () => useStore.setState({ settingsTab: id })]))
  })
  const r = settings.routine
  const setRoutine = (patch: Partial<typeof r>): void => void C.updateSettings({ routine: { ...r, ...patch } })

  return (
    <Shell title="Settings">
      <section className="settings">
        <h1 className="h1">Settings</h1>
        <div className="settings-body">
          <SettingsTabs tab={tab} />
          <div className="settings-panel" role="tabpanel" id="settings-panel" aria-labelledby={`tab-${tab}`} key={tab}>
            {tab === 'routine' && (
              <div className="set-group" aria-labelledby="set-routine">
                <h2 id="set-routine" className="h2">Your routine</h2>
                <div className="set-grid">
                  <Stepper label="Reps" value={r.reps} min={1} max={100} unit="reps" onChange={(v) => setRoutine({ reps: v })} />
                  <Stepper label="Daily quota" value={settings.dailyQuota} min={5} max={500} step={5} unit="reps a day" onChange={(v) => void C.updateSettings({ dailyQuota: v })} />
                  <label className="field">
                    <span className="field-label">Exercise</span>
                    <select value={r.exerciseId} onChange={(e) => setRoutine({ exerciseId: e.target.value })}>
                      {EXERCISE_LIST.map((e) => <option key={e.id} value={e.id}>{e.name}{e.beta ? ' (Beta)' : ''}</option>)}
                    </select>
                  </label>
                </div>
                {r.reps < RANKED_SET_REPS && <p className="fine" data-testid="small-set-note">Sets under {RANKED_SET_REPS} reps still count, but earn less SR.</p>}
                <p className="fine">The daily quota counts camera-counted reps from every set that day. Miss it and your streak breaks, you lose some XP and your fighter goes a little soft. Double it to earn a streak freeze.</p>
                <div className="nudge-row">
                  <label className="check">
                    <input type="checkbox" checked={settings.quotaNudge.enabled} data-testid="nudge-setting"
                      onChange={(e) => void C.updateSettings({ quotaNudge: { ...settings.quotaNudge, enabled: e.target.checked } })} />
                    Nudge me in the evening if my quota isn't done
                  </label>
                  {settings.quotaNudge.enabled && (
                    <label className="field inline">
                      <span className="field-label">after</span>
                      <select value={settings.quotaNudge.hour} onChange={(e) => void C.updateSettings({ quotaNudge: { ...settings.quotaNudge, hour: Number(e.target.value) } })}>
                        {[16, 17, 18, 19, 20, 21, 22].map((h) => <option key={h} value={h}>{new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' })}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                <p className="fine" data-testid="safety-note">Stop if something hurts or you feel dizzy or faint. If you're injured, pregnant or have a health condition, ask a doctor before you start. Fewer reps, squats or knee push-ups are always fine.</p>
                <p className="fine">Rep standards are provisional and visible in Diagnostics. Knee push-ups are their own exercise, never counted as failed push-ups. Sit-up detection is in Beta.</p>
              </div>
            )}
            {tab === 'games' && <>
              <div className="set-group" aria-labelledby="set-games">
                <h2 id="set-games" className="h2">Games</h2>
                <p className="fine">The selected game is what the Launch button opens. LevelUp opens your shortcut the same way a double-click does; it doesn't block your game any other way, and it never touches the game itself.</p>
                <GamesEditor />
                <FpsLockSettings />
              </div>
              <RankSettings />
            </>}
            {tab === 'alarms' && <CoachSettings />}
            {tab === 'camera' && <>
              <div className="set-group" aria-labelledby="set-camera">
                <h2 id="set-camera" className="h2">Camera</h2>
                <div className="row tight">
                  <button className="btn" onClick={() => C.go('setup', 'settings')}>Open camera setup</button>
                  <button className="btn ghost" onClick={() => setPhone(true)}>Use your phone as a camera</button>
                </div>
                <p className="fine">The camera only turns on during camera setup, a set, a flex check and Diagnostics, and when the alarm rings if you switched on hands-free sets. Video stays on this PC. Nothing is saved unless you switch on highlight videos.</p>
              </div>
              <HighlightSettings />
              <PhoneSettings />
              <FlexSettings />
            </>}
            {tab === 'streaming' && <>
              <StreamWidgetSettings />
              <DiscordSettings />
              <TwitchSettings />
            </>}
            {tab === 'app' && <>
              <div className="set-group" aria-labelledby="set-a11y">
                <h2 id="set-a11y" className="h2">Motion and sound</h2>
                <fieldset className="radios pills">
                  <legend className="field-label">Animations</legend>
                  {([['system', 'Follow Windows setting'], ['reduced', 'Reduce motion'], ['full', 'Full motion']] as const).map(([v, label]) => (
                    <label key={v} className="radio"><input type="radio" name="motion" checked={settings.motion === v} onChange={() => void C.updateSettings({ motion: v })} /> {label}</label>
                  ))}
                </fieldset>
                <div className="row tight">
                  <label className="check"><input type="checkbox" checked={settings.voice} onChange={(e) => void C.updateSettings({ voice: e.target.checked })} data-testid="settings-voice" /> Count reps out loud and say what to fix, with this PC's own voice</label>
                  <button className="btn small ghost" onClick={() => { if (!speak('7. Lower.')) play('rep', { rep: { n: 7, target: 10 }, always: true }) }}>Preview voice</button>
                </div>
                <SoundBoard />
              </div>
              <div className="set-group" aria-labelledby="set-startup">
                <h2 id="set-startup" className="h2">Start with Windows</h2>
                <StartWithWindows />
              </div>
              <UpdateSettings />
              <div className="set-group" aria-labelledby="set-data">
                <h2 id="set-data" className="h2">Your data</h2>
                <p className="fine">Everything stays in a folder on this PC. There's no account and nothing is uploaded.</p>
                <div className="row tight">
                  <button className="btn" onClick={async () => {
                    const res = await window.readyup.exportHistory()
                    setExported(res.ok ? `Saved to ${res.path}` : res.reason === 'cancelled' ? null : `Couldn't save: ${res.message ?? ''}`)
                  }}>Export history…</button>
                  <button className="btn" onClick={() => C.go('diagnostics')}>Diagnostics</button>
                  <button className="btn" onClick={() => C.go('onboarding')}>Play the intro again</button>
                </div>
                {exported && <p className="fine" role="status">{exported}</p>}
                <div className="set-danger"><button className="btn danger small" onClick={() => setConfirmDelete(true)}>Delete everything…</button></div>
              </div>
            </>}
          </div>
        </div>
      </section>
      <PhoneHelp open={phone} onClose={() => setPhone(false)} />
      <Sheet
        open={confirmDelete}
        title="Delete everything?"
        onClose={() => setConfirmDelete(false)}
        actions={<>
          <button className="btn" onClick={() => setConfirmDelete(false)}>Keep my data</button>
          <button className="btn danger" onClick={() => { setConfirmDelete(false); void C.deleteEverything() }}>Delete everything</button>
        </>}
      >
        <p>This removes your history, fighter, flex photos, highlight clips, games and settings from this PC, signs you out of Twitch and gives Overwatch its own frame rate back. It can't be undone. Finished highlight videos stay in your Videos folder, under LevelUp, until you delete them there.</p>
      </Sheet>
    </Shell>
  )
}

/** Phone view: your ready check on your phone over home Wi-Fi, paired by QR code. Off until switched on. */
function PhoneSettings(): React.JSX.Element {
  const p = useStore((s) => s.settings.phoneView)
  const [status, setStatus] = useState<PhoneStatus | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    void window.readyup.phoneStatus().then((st) => { if (live) setStatus(st) })
    return () => { live = false }
  }, [p.enabled, p.port])
  const qr = status?.qr
  return (
    <div className="set-group" aria-labelledby="set-phone">
      <h2 id="set-phone" className="h2">Phone</h2>
      <label className="check">
        <input type="checkbox" checked={p.enabled} onChange={(e) => void C.updateSettings({ phoneView: { ...p, enabled: e.target.checked } })} />
        See your ready check on your phone (same Wi-Fi)
      </label>
      {p.enabled && (
        <div className="phone-setup">
          {qr && status?.url ? (
            <>
              <QrCode qr={qr} label="QR code for the phone view" testId="phone-qr" />
              <ol className="phone-steps fine">
                <li>Open your phone's camera and point it at the code.</li>
                <li>Tap the link. Your ready check shows up live.</li>
                <li>On iPhone: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. It opens like an app from then on.</li>
              </ol>
              <div className="row tight">
                <code className="widget-url" data-testid="phone-url">{status.url.replace(/\/p\/[^/]+\/$/, '/p/••••/')}</code>
                <button className="btn small" onClick={() => { void window.readyup.copyText(status.url!).then(() => setCopied(true)) }}>{copied ? 'Copied' : 'Copy link'}</button>
                <button className="btn small" onClick={() => { setCopied(false); void window.readyup.phoneNewCode().then(setStatus) }}>New code</button>
              </div>
            </>
          ) : (
            !status?.error && <p className="fine">Starting…</p>
          )}
          {status?.error && <p className="fine warn" role="alert">{status.error}</p>}
          {status?.running && status.url && <p className="fine ok" role="status">Phone view is on. If Windows asks, allow LevelUp on <strong>private networks</strong>.</p>}
        </div>
      )}
      <p className="fine">Your phone sees your phase, reps, quota, streak, level and fighter. Text only, never video. It works only on your home network, and only for phones that scanned the code. New code unpairs them all.</p>
    </div>
  )
}

/** Streamlabs / OBS widget: off until switched on, served only on this PC. */
function StreamWidgetSettings(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const w = settings.streamWidget
  const [status, setStatus] = useState<{ running: boolean; url: string | null; error: string | null } | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    void window.readyup.widgetStatus().then((st) => { if (live) setStatus(st) })
    return () => { live = false }
  }, [w.enabled, w.port])
  const url = status?.url ?? `http://127.0.0.1:${w.port}/widget`
  return (
    <div className="set-group" aria-labelledby="set-stream">
      <h2 id="set-stream" className="h2">Stream widget</h2>
      <label className="check">
        <input type="checkbox" checked={w.enabled} onChange={(e) => void C.updateSettings({ streamWidget: { ...w, enabled: e.target.checked } })} />
        Show your ready check on stream (Streamlabs Desktop or OBS)
      </label>
      {w.enabled && (
        <div className="widget-setup">
          <p className="fine">Add a <strong>Browser Source</strong> with this address, 960 × 240, and leave the background transparent:</p>
          <div className="row tight">
            <code className="widget-url" data-testid="widget-url">{url}</code>
            <button className="btn small" onClick={() => { void window.readyup.copyText(url).then(() => setCopied(true)) }}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
          {status?.error && <p className="fine warn" role="alert">{status.error}</p>}
          {status?.running && <p className="fine ok" role="status">Widget is live on this PC.</p>}
        </div>
      )}
      <p className="fine">It shows your phase, rep count, level, streak, quota and fighter. It's only reachable from this PC (127.0.0.1) and never includes video.</p>
    </div>
  )
}

const DISCORD_STATUS: Record<string, string> = {
  connected: 'Showing on your Discord profile.',
  connecting: 'Looking for the Discord app…',
  no_discord: "Discord isn't open. LevelUp will connect when it is.",
  not_configured: 'Coming soon: the LevelUp Discord app is being set up.',
  off: ''
}

/** Discord Rich Presence through the Discord app on this PC. */
function DiscordSettings(): React.JSX.Element {
  const on = useStore((s) => s.settings.discordPresence)
  const [status, setStatus] = useState<string>('off')
  useEffect(() => {
    let live = true
    const poll = (): void => void window.readyup.discordStatus().then((st) => { if (live) setStatus(st) })
    poll()
    const id = window.setInterval(poll, 2000)
    return () => { live = false; window.clearInterval(id) }
  }, [on])
  return (
    <div className="set-group" aria-labelledby="set-discord">
      <h2 id="set-discord" className="h2">Discord</h2>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => void C.updateSettings({ discordPresence: e.target.checked })} />
        Show what you're doing on your Discord profile
      </label>
      {on && DISCORD_STATUS[status] && <p className={`fine ${status === 'connected' ? 'ok' : ''}`} role="status" data-testid="discord-status">{DISCORD_STATUS[status]}</p>}
      <p className="fine">Friends see things like "Push-ups 4/10 · LV 6 · 5-day streak". It goes through the Discord app on this PC; LevelUp itself sends nothing over the internet.</p>
    </div>
  )
}

/** Highlight videos: the switch, what they show, and the clips waiting. */
function HighlightSettings(): React.JSX.Element {
  const clips = useStore((s) => s.highlights?.clips.length ?? 0)
  const [asking, setAsking] = useState(false)
  useEffect(() => { void refreshHighlights() }, [])
  const remove = async (): Promise<void> => {
    setAsking(false)
    useStore.setState({ highlights: await window.readyup.highlightsDeleteClips() })
    C.toast('The clips are deleted.')
  }
  return (
    <div className="set-group" aria-labelledby="set-highlights">
      <h2 id="set-highlights" className="h2">Highlight videos</h2>
      <HighlightsSwitch />
      <p className="fine">You see a Filming mark on the picture whenever it films. No sound is recorded and nothing is uploaded. Clips are encrypted and deleted once their videos are made. Finished videos go to your Videos folder, under LevelUp. Watch them from Home <Kbd>V</Kbd>.</p>
      {clips > 0 && <div className="set-danger"><button className="btn ghost small" onClick={() => setAsking(true)} data-testid="highlights-delete">Delete {clips} waiting clip{clips === 1 ? '' : 's'}…</button></div>}
      <Sheet open={asking} title="Delete the waiting clips?" onClose={() => setAsking(false)}
        actions={<>
          <button className="btn" onClick={() => setAsking(false)}>Keep them</button>
          <button className="btn danger" onClick={() => void remove()} data-testid="highlights-delete-confirm">Delete clips</button>
        </>}>
        <p>The next videos will only have sets you film from now on. Finished videos stay.</p>
      </Sheet>
    </div>
  )
}

function FlexSettings(): React.JSX.Element {
  const f = useStore((s) => s.settings.flexCheck)
  const count = useStore((s) => s.flex?.taken.length ?? 0)
  const [asking, setAsking] = useState(false)
  useEffect(() => { void C.refreshFlex() }, [])
  const toggle = async (on: boolean): Promise<void> => {
    const salt = f.salt || (crypto.getRandomValues(new Uint32Array(1))[0]! & 0x7fffffff)
    await C.updateSettings({ flexCheck: { enabled: on, salt } })
    if (on) await C.refreshFlex()
  }
  return (
    <div className="set-group" aria-labelledby="set-flex">
      <h2 id="set-flex" className="h2">Flex check</h2>
      <label className="check">
        <input type="checkbox" checked={f.enabled} onChange={(e) => void toggle(e.target.checked)} data-testid="flex-setting" />
        One body photo a day: a specific shot, just before or after a set
      </label>
      <p className="fine">Photos are encrypted and stay on this PC. Turning this off keeps the photos you have. Delete one at a time from the <span className="nowrap"><button className="linkish" onClick={() => C.go('flex')}>flex timeline</button>.</span></p>
      {count > 0 && (
        <div className="set-danger">
          <button className="btn ghost small" onClick={() => setAsking(true)} data-testid="flex-delete-all">Delete all flex photos…</button>
        </div>
      )}
      <FlexDeleteAllSheet open={asking} count={count} onClose={() => setAsking(false)} />
    </div>
  )
}

/** Deleting every photo asks for a typed phrase, so it never happens by a stray click or keypress. */
function FlexDeleteAllSheet({ open, count, onClose }: { open: boolean; count: number; onClose: () => void }): React.JSX.Element {
  const [typed, setTyped] = useState('')
  const matches = typed.trim().toLowerCase() === FLEX_DELETE_ALL_PHRASE
  const close = (): void => { setTyped(''); onClose() }
  const remove = async (): Promise<void> => {
    if (!matches) return
    const ok = await window.readyup.flexDeleteAll(FLEX_DELETE_ALL_PHRASE)
    close()
    await C.refreshFlex()
    if (ok) C.toast('Every flex check photo is deleted.')
  }
  return (
    <Sheet open={open} title="Delete every flex check photo?" onClose={close}
      actions={<>
        <button className="btn ghost" onClick={close}>Keep them</button>
        <button className="btn danger" onClick={() => void remove()} disabled={!matches} data-testid="flex-delete-all-confirm">Delete all photos</button>
      </>}>
      <p>This removes {count === 1 ? 'your 1 photo' : `all ${count} photos`} and their key from this PC. It can't be undone.</p>
      <form onSubmit={(e) => { e.preventDefault(); void remove() }}>
        <label className="field">
          <span>Type “{FLEX_DELETE_ALL_PHRASE}” to confirm</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} data-testid="flex-delete-all-phrase" />
        </label>
      </form>
    </Sheet>
  )
}

function TwitchSettings(): React.JSX.Element {
  const [st, setSt] = useState<TwitchStatusView | null>(null)
  useEffect(() => {
    let live = true
    const poll = (): void => void window.readyup.twitchStatus().then((v) => { if (live) setSt(v) })
    poll()
    const id = window.setInterval(poll, 1500)
    return () => { live = false; window.clearInterval(id) }
  }, [])
  const act = (p: Promise<TwitchStatusView>): void => void p.then(setSt)
  if (!st) return <div className="set-group" aria-labelledby="set-twitch"><h2 id="set-twitch" className="h2">Twitch</h2></div>
  return (
    <div className="set-group" aria-labelledby="set-twitch">
      <h2 id="set-twitch" className="h2">Twitch</h2>
      {st.state === 'not_configured' && <p className="fine" data-testid="twitch-status">Twitch sign-in arrives with the first release (LevelUp needs its own Twitch app first).</p>}
      {st.state === 'signed_out' && (
        <div className="row">
          <button className="btn" onClick={() => act(window.readyup.twitchSignIn())} data-testid="twitch-sign-in">Sign in with Twitch</button>
        </div>
      )}
      {st.state === 'waiting' && (
        <div className="twitch-code" role="status">
          <p>Go to <b>twitch.tv/activate</b> and enter this code:</p>
          <p className="code" data-testid="twitch-code">{st.userCode}</p>
          <div className="row">
            <button className="btn gold" onClick={() => void window.readyup.twitchOpenActivate()}>Open twitch.tv/activate</button>
            <button className="btn ghost" onClick={() => act(window.readyup.twitchCancel())}>Cancel</button>
          </div>
        </div>
      )}
      {st.state === 'signed_in' && (
        <>
          <div className="row">
            <p className="ok" data-testid="twitch-status">Signed in as <b>{st.login}</b>.</p>
            <button className="btn ghost small" onClick={() => act(window.readyup.twitchSignOut())} data-testid="twitch-sign-out">Sign out</button>
          </div>
          <ChallengeSettings />
        </>
      )}
      {st.state === 'error' && (
        <div className="row">
          <p className="fine" role="alert" style={{ color: 'var(--ember)' }}>{st.message}</p>
          <button className="btn small" onClick={() => act(window.readyup.twitchSignIn())}>Try again</button>
        </div>
      )}
      <p className="fine">Optional. LevelUp asks only to read channel-point redemptions and chat, for viewer challenges. It can't post or change your channel. The sign-in is stored encrypted on this PC; Sign out deletes it and tells Twitch to cancel it.</p>
    </div>
  )
}

const LINK_COPY: Record<ChallengeView['status'], string> = {
  off: 'Not listening.',
  connecting: 'Connecting to your chat…',
  live: 'Listening to your chat and channel points.',
  retrying: "Lost the connection to Twitch. Trying again in a few seconds."
}

/** Viewer challenges: "!pushups 20" in chat or a "Push-ups" channel-point reward queues a set. Off by default. */
function ChallengeSettings(): React.JSX.Element {
  const rules = useStore((s) => s.settings.challenges)
  const [view, setView] = useState<ChallengeView | null>(null)
  useEffect(() => {
    let live = true
    void window.readyup.challengeState().then((v) => { if (live) setView(v) })
    const off = window.readyup.onChallenge((v) => setView(v))
    return () => { live = false; off() }
  }, [])
  const set = (patch: Partial<typeof rules>): void => void C.updateSettings({ challenges: { ...rules, ...patch } })
  const toggleExercise = (id: string, on: boolean): void =>
    set({ allowed: on ? [...new Set([...rules.allowed, id])] : rules.allowed.filter((x) => x !== id) })
  const queued = view?.state.queue.length ?? 0
  return (
    <div className="challenge-set" data-testid="challenge-settings">
      <label className="check">
        <input type="checkbox" checked={rules.enabled} data-testid="challenge-setting" onChange={(e) => set({ enabled: e.target.checked })} />
        Let viewers challenge me to sets
      </label>
      {rules.enabled && (
        <>
          <p className="fine" role="status" data-testid="challenge-status">
            {LINK_COPY[view?.status ?? 'off']}
            {queued > 0 && <> <b>{queued}</b> {queued === 1 ? 'challenge' : 'challenges'} waiting.</>}
            {view?.state.streamReps ? <> {view.state.streamReps} of {rules.maxRepsPerStream} reps taken this stream.</> : null}
          </p>
          <label className="check">
            <input type="checkbox" checked={rules.paused} data-testid="challenge-pause" onChange={(e) => set({ paused: e.target.checked })} />
            Pause new challenges
          </label>
          <fieldset className="radios">
            <legend className="field-label">Viewers can pick</legend>
            {EXERCISE_LIST.filter((e) => !e.beta).map((e) => (
              <label key={e.id} className="check">
                <input type="checkbox" checked={rules.allowed.includes(e.id)} onChange={(ev) => toggleExercise(e.id, ev.target.checked)} />
                {e.name}
              </label>
            ))}
          </fieldset>
          <div className="set-grid">
            <Stepper label="Most per challenge" value={rules.maxRepsPerChallenge} min={5} max={100} step={5} unit="reps" onChange={(v) => set({ maxRepsPerChallenge: v })} />
            <Stepper label="Most per stream" value={rules.maxRepsPerStream} min={50} max={1000} step={50} unit="reps" onChange={(v) => set({ maxRepsPerStream: v })} />
            <Stepper label="Same viewer again after" value={Math.round(rules.viewerCooldownMs / 60_000)} min={1} max={60} unit="min" onChange={(v) => set({ viewerCooldownMs: v * 60_000 })} />
          </div>
          <div className="row tight">
            <button className="btn ghost small" disabled={!queued} onClick={() => void window.readyup.challengeSkip().then(setView)}>Skip the next one</button>
            <button className="btn ghost small" onClick={() => void window.readyup.challengeReset().then(setView)} data-testid="challenge-reset">New stream: clear the queue</button>
          </div>
          <p className="fine">Viewers type <b>!pushups 20</b> or <b>!squats 15</b>, or redeem a channel-point reward named after an exercise. Asks over your caps get trimmed, everything else waits in a short queue. LevelUp never posts in your chat.</p>
        </>
      )}
    </div>
  )
}

function fpsLockCopy(v: FpsLockView | null): string {
  if (!v) return ''
  switch (v.state) {
    case 'off': return ''
    case 'no_file': return "Couldn't find Overwatch's settings file in Documents\\Overwatch\\Settings. Open Overwatch once, then come back."
    case 'locked': return v.running ? 'Overwatch is open. The lock takes hold when it closes.' : `Locked at ${v.fps} FPS. Finish a ready check and launch from LevelUp to play at your own limit.`
    case 'unlocked': return v.running ? 'Earned: Overwatch is running at your own limit. It locks again when it closes.' : 'Earned: launching at your own limit.'
    case 'error': return v.message
  }
}

/** Overwatch FPS lock (no admin). Off by default. */
function FpsLockSettings(): React.JSX.Element {
  const lock = useStore((s) => s.settings.fpsLock)
  const store = useStore((s) => s.runtime?.distribution === 'store')
  const [view, setView] = useState<FpsLockView | null>(null)
  useEffect(() => {
    let live = true
    void window.readyup.fpsLockStatus().then((v) => { if (live) setView(v) })
    const off = window.readyup.onFpsLock((e) => setView(e.status))
    return () => { live = false; off() }
  }, [])
  const copy = fpsLockCopy(view)
  return (
    <div className="fps-lock" data-testid="fps-lock-settings">
      <label className="check">
        <input type="checkbox" checked={lock.overwatch} data-testid="fps-lock-setting"
          onChange={(e) => void C.updateSettings({ fpsLock: { ...lock, overwatch: e.target.checked } })} />
        Lock Overwatch's frame rate until I've earned it
      </label>
      {lock.overwatch && (
        <label className="field inline">
          <span className="field-label">Locked at</span>
          <select value={lock.fps} data-testid="fps-lock-fps" onChange={(e) => void C.updateSettings({ fpsLock: { ...lock, fps: Number(e.target.value) } })}>
            {[15, 20, 30].map((f) => <option key={f} value={f}>{f} FPS</option>)}
          </select>
        </label>
      )}
      {copy && <p className={view?.state === 'error' || view?.state === 'no_file' ? 'fine warn' : 'fine'} role="status" data-testid="fps-lock-status">{copy}</p>}
      <p className="fine">LevelUp changes one line in Overwatch's own settings file (the frame rate cap) and saves your number first. No admin rights, and it never touches the game itself. Switch this off and your own limit comes straight back, or as soon as Overwatch closes if it's open.{store && ' Switch it off before you uninstall LevelUp: Windows gives Store apps no chance to put it back.'}</p>
    </div>
  )
}

/** Overwatch rank for the season track: typed in on the Season screen, or read from your own public profile. */
function RankSettings(): React.JSX.Element {
  const o = useStore((s) => s.settings.owRank)
  const [tag, setTag] = useState(o.battleTag ? o.battleTag.replace('-', '#') : '')
  const [bad, setBad] = useState(false)
  const set = (patch: Partial<typeof o>): void => void C.updateSettings({ owRank: { ...o, ...patch } })
  const saveTag = (): void => {
    const parsed = parseBattleTag(tag)
    setBad(tag.trim() !== '' && !parsed)
    if (parsed && parsed !== o.battleTag) set({ battleTag: parsed })
    if (tag.trim() === '' && o.battleTag) set({ battleTag: null, profile: false })
  }
  return (
    <div className="set-group" aria-labelledby="set-rank">
      <h2 id="set-rank" className="h2">Overwatch rank</h2>
      <p className="fine">Your rank climbs one lane of the season track and your reps climb the other. Type it in on the Rank screen, or let LevelUp read it.</p>
      <label className="field">
        <span className="field-label">BattleTag</span>
        <input value={tag} maxLength={40} placeholder="Name#1234" autoComplete="off" spellCheck={false} data-testid="rank-battletag"
          onChange={(e) => { setTag(e.target.value); setBad(false) }} onBlur={saveTag} onKeyDown={(e) => { if (e.key === 'Enter') saveTag() }}
          aria-invalid={bad} aria-describedby={bad ? 'tag-help' : undefined} />
      </label>
      {bad && <p className="fine warn" id="tag-help" role="alert">That doesn't look like a BattleTag. It's your name, a #, then 4 to 6 numbers.</p>}
      <label className="check">
        <input type="checkbox" checked={o.profile} disabled={!o.battleTag} data-testid="rank-profile"
          onChange={(e) => set({ profile: e.target.checked })} />
        Read my rank from my public Overwatch profile
      </label>
      {o.profile && (
        <fieldset className="radios">
          <legend className="field-label">Platform</legend>
          <label className="radio"><input type="radio" name="ow-platform" checked={o.platform === 'pc'} onChange={() => set({ platform: 'pc' })} /> PC</label>
          <label className="radio"><input type="radio" name="ow-platform" checked={o.platform === 'console'} onChange={() => set({ platform: 'console' })} /> Console</label>
        </fieldset>
      )}
      <p className="fine">When this is on, LevelUp asks overwatch.blizzard.com for your career profile page (your BattleTag is in the address) when it starts, a few minutes after an Overwatch match, and when you press Check. It talks to no other site and sends nothing else. Your profile has to be public: in Overwatch, Options, Social, Career profile visibility. LevelUp never touches the game itself.</p>
      <div className="set-grid">
        <label className="field">
          <span className="field-label">Track follows</span>
          <select value={o.focus} onChange={(e) => set({ focus: e.target.value as typeof o.focus })} data-testid="rank-focus">
            <option value="best">My best role</option>
            {OW_ROLES.map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Season goal</span>
          <select value={o.goal} onChange={(e) => set({ goal: e.target.value as typeof o.goal })} data-testid="rank-goal">
            {OW_TIERS.map((t) => <option key={t} value={t}>{TIER_NAME[t]}</option>)}
          </select>
        </label>
      </div>
      <div className="row tight"><button className="btn small ghost" onClick={() => C.go('season')}>Open the season track</button></div>
    </div>
  )
}

/** Set coach: a set after every game (never mid-match), or on a play timer. Quiet with no game open, unless switched on. */
function CoachSettings(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const c = settings.coach
  const unit = exerciseById(settings.routine.exerciseId).copy.unit
  const set = (patch: Partial<typeof c>): void => void C.updateSettings({ coach: { ...c, ...patch } })
  const preview = (): void => {
    const stop = startAlarm()
    window.setTimeout(stop, 1500)
  }
  return (
    <div className="set-group" aria-labelledby="set-coach">
      <h2 id="set-coach" className="h2">Sets between games</h2>
      <label className="check"><input type="checkbox" checked={c.enabled} onChange={(e) => set({ enabled: e.target.checked })} data-testid="coach-enabled" /> Ring for a set while you're gaming</label>
      {c.enabled && (
        <>
          <fieldset className="radios pills">
            <legend className="field-label">While you play</legend>
            {([[1, 'After every game'], [2, 'After every other game'], [3, 'After every third game']] as const).map(([n, label]) => (
              <label key={n} className="radio"><input type="radio" name="every-games" checked={c.ringOn !== 'loss' && c.everyGames === n} onChange={() => set({ everyGames: n, ringOn: 'games' })} /> {label}</label>
            ))}
            <label className="radio"><input type="radio" name="every-games" checked={c.ringOn === 'loss'} onChange={() => set({ ringOn: 'loss' })} data-testid="coach-ring-loss" /> After every loss</label>
            <label className="radio"><input type="radio" name="every-games" checked={c.ringOn === 'time'} onChange={() => set({ ringOn: 'time' })} data-testid="coach-ring-time" /> On a play timer</label>
          </fieldset>
          {c.ringOn === 'time' && (
            <>
              <Stepper label="Set after" value={c.playMinutes} min={15} max={180} step={5} unit="min of play" onChange={(v) => set({ playMinutes: v })} />
              <p className="fine">The timer starts when you open a game and stops when you close it. When time's up, your set comes at the end of that match.</p>
            </>
          )}
          {c.ringOn === 'loss' && <p className="fine">Wins are free. Three games in a row without a loss still ring once, so a hot streak earns its set too.</p>}
          <p className="fine">Never mid-match.</p>
          <More label="How LevelUp knows a match ended"><p className="fine">VALORANT tells LevelUp when a match ends through the Riot Client on this PC. For Overwatch 2 and Marvel Rivals, LevelUp spots the Victory or Defeat screen. <span className="mono">Ctrl+Alt+M</span> always works too, and closing the game counts it if it was open for a few minutes. While a game is open, quitting LevelUp takes a 3-second hold.</p></More>
          <label className="check"><input type="checkbox" checked={c.matchScreen} onChange={(e) => set({ matchScreen: e.target.checked })} data-testid="coach-match-screen" /> Spot the end-of-match screen</label>
          <More><p className="fine">While Overwatch 2 or Marvel Rivals is open, LevelUp glances at a small copy of your screen every few seconds for the result word, and looks closely when the game's sound cuts out the way it does when a match ends. It stays in memory and is never saved or sent.</p></More>
          <label className="check"><input type="checkbox" checked={c.matchSound} onChange={(e) => set({ matchSound: e.target.checked })} data-testid="coach-match-sound" /> Learn the end-of-match sound</label>
          <More><p className="fine">Each time the screen spots a match end, LevelUp keeps the shape of the sound that played (24 loudness numbers, not a recording). After two matches it can hear the end on its own, even in exclusive full screen. Nothing is recorded or sent.</p></More>
          <label className="check"><input type="checkbox" checked={c.resultReps.enabled} onChange={(e) => set({ resultReps: { ...c.resultReps, enabled: e.target.checked } })} data-testid="coach-result-reps" /> Losses cost more reps</label>
          {c.resultReps.enabled && (
            <>
              <div className="set-grid">
              <Stepper label="After a defeat" value={c.resultReps.loss} min={1} max={100} step={1} unit={unit} onChange={(v) => set({ resultReps: { ...c.resultReps, loss: v } })} />
              <Stepper label="After a victory" value={c.resultReps.win} min={1} max={100} step={1} unit={unit} onChange={(v) => set({ resultReps: { ...c.resultReps, win: v } })} />
              </div>
              <p className="fine">The end screen says which. Any loss since your last set makes it a defeat set. When LevelUp can't read the result, you get your usual {settings.routine.reps}, or own the loss and take {c.resultReps.loss}.</p>
            </>
          )}
          <fieldset className="radios pills">
            <legend className="field-label">When a match ends, pull me in</legend>
            {([[0, 'Right away'], [5, 'After 5 seconds'], [10, 'After 10 seconds'], [20, 'After 20 seconds']] as const).map(([n, label]) => (
              <label key={n} className="radio"><input type="radio" name="countdown" checked={c.countdownSeconds === n} onChange={() => set({ countdownSeconds: n })} /> {label}</label>
            ))}
          </fieldset>
          <label className="check"><input type="checkbox" checked={c.handsFree === true} onChange={(e) => set({ handsFree: e.target.checked })} data-testid="coach-hands-free" /> Hands-free sets</label>
          <p className="fine">When the alarm rings, LevelUp turns your camera on and the set starts once you're in position. No key to press. If nobody gets into position within {HANDS_FREE_CAMERA_MINUTES} minutes, the camera switches off again. The picture stays on this PC and is never saved.</p>
          <label className="check"><input type="checkbox" checked={c.ringWithoutGame} onChange={(e) => set({ ringWithoutGame: e.target.checked })} data-testid="coach-without-game" /> Also ring when no game is open</label>
          {!c.ringWithoutGame && <p className="fine">Off: LevelUp stays quiet until you open a game. A set that's due when you close one still rings.</p>}
          {c.ringWithoutGame && (
            <>
              <Stepper label="First set after the PC starts" value={c.firstWorkMinutes} min={15} max={180} step={5} unit="min" onChange={(v) => set({ firstWorkMinutes: v })} />
              <Stepper label="Then every" value={c.workMinutes} min={15} max={180} step={5} unit="min" onChange={(v) => set({ workMinutes: v })} />
            </>
          )}
          <div className="row tight">
            <label className="check"><input type="checkbox" checked={c.sounds} onChange={(e) => set({ sounds: e.target.checked })} /> Alarm sound</label>
            <button className="btn small ghost" onClick={preview}>Hear the alarm</button>
          </div>
        </>
      )}
    </div>
  )
}
