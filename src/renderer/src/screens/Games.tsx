import { useState } from 'react'
import { GAME_PRESETS, type GamePreset } from '@shared/game-presets'
import type { Game } from '@shared/ipc'
import * as C from '../state/controller'
import { useStore } from '../state/store'

/**
 * Add, test and choose game shortcuts. "Find my games" looks at Steam's manifests, Start Menu and desktop shortcuts and
 * Windows' installed apps list (local, read-only). Nothing is the default until you pick it.
 */
export function GamesEditor(): React.JSX.Element {
  const settings = useStore((s) => s.settings)
  const [draft, setDraft] = useState<{ name: string; kind: Game['kind']; target: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const pick = async (): Promise<void> => {
    setError(null)
    const picked = await window.readyup.pickShortcut()
    if (picked) setDraft({ name: picked.suggestedName, kind: 'file', target: picked.path })
  }
  const add = async (game: Game, note?: string): Promise<boolean> => {
    const check = await window.readyup.validateGame(game)
    if (!check.ok) {
      setError(check.error)
      return false
    }
    const games = [...settings.games, game]
    await C.updateSettings({ games, routine: { ...settings.routine, gameId: settings.routine.gameId ?? game.id } })
    setError(null)
    setStatus(`Added ${game.name}.${note ? ` ${note}` : ''} Use Test launch to check it opens.`)
    return true
  }
  const save = async (): Promise<void> => {
    if (!draft) return
    if (await add({ id: crypto.randomUUID(), name: draft.name.trim(), kind: draft.kind, target: draft.target.trim() })) setDraft(null)
  }
  const addPreset = (p: GamePreset): Promise<boolean> =>
    add({ id: crypto.randomUUID(), name: settings.games.some((g) => g.name === p.name) ? `${p.name} (${p.via})` : p.name, kind: 'url', target: p.target }, p.note)
  const presets = GAME_PRESETS.filter((p) => !settings.games.some((g) => g.target === p.target))
  const full = settings.games.length >= 20
  const remove = async (id: string): Promise<void> => {
    const games = settings.games.filter((g) => g.id !== id)
    await C.updateSettings({ games, routine: { ...settings.routine, gameId: settings.routine.gameId === id ? null : settings.routine.gameId } })
  }
  const find = async (): Promise<void> => {
    setError(null)
    const added = await C.findGames()
    setStatus(added.length ? `Found ${added.join(', ')}. Pick the one your ready check launches.` : 'No new games found. Add one below if yours is missing.')
  }
  const test = async (g: Game): Promise<void> => {
    const r = await window.readyup.launchGame(g.id, null)
    setStatus(r.ok ? `Opened ${g.name}. If it started, you're set.` : r.error)
  }

  return (
    <div className="games">
      {settings.games.length === 0 && !draft && <p className="muted">No games yet. Find the ones on this PC, add one in a click, choose a shortcut, or paste a launcher link.</p>}
      <ul className="game-list">
        {settings.games.length > 0 && (
          <li>
            <label className="radio">
              <input type="radio" name="default-game" checked={!C.chosenGame(settings)} onChange={() => void C.updateSettings({ routine: { ...settings.routine, gameId: null } })} />
              <span><strong>No game</strong><small>Ready checks end without launching anything</small></span>
            </label>
          </li>
        )}
        {settings.games.map((g) => (
          <li key={g.id}>
            <label className="radio">
              <input type="radio" name="default-game" checked={settings.routine.gameId === g.id} onChange={() => void C.updateSettings({ routine: { ...settings.routine, gameId: g.id } })} />
              <span><strong>{g.name}</strong><small className="mono">{g.target}</small></span>
            </label>
            <span className="row tight">
              <button className="btn small" onClick={() => void test(g)}>Test launch</button>
              <button className="btn small ghost" onClick={() => void remove(g.id)} aria-label={`Remove ${g.name}`}>Remove</button>
            </span>
          </li>
        ))}
      </ul>
      {draft ? (
        <div className="card draft">
          <label className="field"><span className="field-label">Name</span><input value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label className="field">
            <span className="field-label">{draft.kind === 'file' ? 'Shortcut' : 'Launcher link'}</span>
            <input value={draft.target} readOnly={draft.kind === 'file'} placeholder="steam://rungameid/2767030" onChange={(e) => setDraft({ ...draft, target: e.target.value })} />
          </label>
          {error && <p className="fine warn" role="alert">{error}</p>}
          <div className="row tight">
            <button className="btn primary" disabled={!draft.name.trim() || !draft.target.trim()} onClick={() => void save()}>Save game</button>
            <button className="btn ghost" onClick={() => { setDraft(null); setError(null) }}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          {presets.length > 0 && !full && (
            <div className="presets" role="group" aria-label="Add a game in one click">
              {presets.map((p) => (
                <button key={p.key} className="btn preset" onClick={() => void addPreset(p)}>
                  <span className="plus" aria-hidden="true">+</span>
                  <span><strong>{p.name}</strong><small>{p.via}</small></span>
                </button>
              ))}
            </div>
          )}
          {error && <p className="fine warn" role="alert">{error}</p>}
          <div className="row tight">
            <button className="btn" disabled={full} onClick={() => void find()} data-testid="find-games">Find my games</button>
            <button className="btn" disabled={full} onClick={() => void pick()}>Choose a shortcut…</button>
            <button className="btn ghost" disabled={full} onClick={() => { setError(null); setDraft({ name: '', kind: 'url', target: '' }) }}>Paste a launcher link</button>
          </div>
        </>
      )}
      {status && <p className="fine" role="status">{status}</p>}
    </div>
  )
}
