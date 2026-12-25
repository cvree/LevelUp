import { useEffect, useRef, useState } from 'react'
import { CUES, EMPTY_PACK, MAX_TURNS, type CueId, type SoundPack, type SoundPackResult } from '@shared/sounds'
import * as C from '../state/controller'
import { canPlay, play as playCue, usePack as applyPack } from '../state/sound'
import { useStore } from '../state/store'

const NAMES: Record<CueId, string> = {
  alarm: 'Set time', tilt: 'Set time after a loss', snooze: 'Five more minutes', locked: 'Camera sees you', back: 'Back to your game', chat: 'Chat calls a set',
  tap: 'Switches', swoosh: 'Changing screens', start: 'Set starts', rep: 'Counted rep', streak: 'Five clean in a row', miss: "Rep that didn't count",
  done: 'Set done', rankup: 'Rank up', launch: 'Game launch', skip: 'Skipped set', hold: 'Holding to quit'
}

/** Sound effects: the switch, the volume, and a board to hear every sound and swap in your own. */
export function SoundBoard(): React.JSX.Element {
  const sfx = useStore((s) => s.settings.sfx)
  const [volume, setVolume] = useState(sfx.volume)
  const [pack, setPack] = useState<SoundPack>(EMPTY_PACK)
  const [note, setNote] = useState<string | null>(null)
  // One preview at a time: a six second victory shouldn't run under the next one.
  const hush = useRef<(() => void) | null>(null)
  const hear = (cue: CueId): void => {
    hush.current?.()
    hush.current = playCue(cue, { always: true })
  }
  useEffect(() => () => hush.current?.(), [])
  const show = (p: SoundPack): void => { setPack(p); applyPack(p) }
  useEffect(() => { void window.readyup.soundPack().then(setPack) }, [])
  const took = (r: SoundPackResult): void => {
    if (r.ok) show(r.pack)
    else if (r.error) setNote(r.error)
  }
  const pick = async (cue: CueId): Promise<void> => {
    const r = await window.readyup.soundPick(cue)
    took(r)
    if (!r.ok) return
    if (await canPlay(cue)) {
      hear(cue)
      setNote(`${NAMES[cue]} has your sound.`)
    } else {
      show(await window.readyup.soundClear(cue, true))
      setNote("LevelUp can't play that file. Try saving it as WAV or MP3.")
    }
  }
  const loadPack = async (): Promise<void> => {
    const r = await window.readyup.soundPackLoad()
    took(r)
    if (!r.ok) return
    hear('done')
    setNote(`${r.pack.name} is on.`)
  }
  const saveVolume = async (): Promise<void> => {
    if (volume === sfx.volume) return
    await C.updateSettings({ sfx: { ...sfx, volume } })
    hear('rep')
  }
  const custom = Object.keys(pack.clips).length > 0
  return (
    <div className="soundboard" data-testid="soundboard">
      <label className="check"><input type="checkbox" checked={sfx.on} data-testid="sfx-on" onChange={(e) => void C.updateSettings({ sfx: { ...sfx, on: e.target.checked } })} /> Sound effects</label>
      <label className="slider"><span>Volume</span>
        <input type="range" min={0} max={100} step={5} value={volume} data-testid="sfx-volume" onChange={(e) => setVolume(Number(e.target.value))}
          onPointerUp={() => void saveVolume()} onKeyUp={() => void saveVolume()} onBlur={() => void saveVolume()} />
        <span className="mono">{volume}%</span>
      </label>
      <details className="more">
        <summary>Sound board: hear them all, or use your own</summary>
        <div>
          <ul className="cues">
            {CUES.map((cue) => {
              const own = pack.clips[cue]
              return (
                <li key={cue}>
                  <button className="btn small cue-play" onClick={() => hear(cue)} aria-label={`Play: ${NAMES[cue]}`} data-testid={`cue-${cue}`}>
                    <span aria-hidden="true">▶</span> {NAMES[cue]}
                  </button>
                  <span className="cue-name">{own ? own.map((c) => c.name).join(', ') : 'LevelUp'}</span>
                  <span className="row tight">
                  {(own?.length ?? 0) < MAX_TURNS && <button className="btn ghost small" aria-label={`${own ? 'Add another sound' : 'Use my own sound'}: ${NAMES[cue]}`} onClick={() => void pick(cue)}>{own ? 'Add…' : 'Use mine…'}</button>}
                  {own && <button className="btn ghost small" aria-label={`Put back LevelUp's sound: ${NAMES[cue]}`} onClick={() => void window.readyup.soundClear(cue).then(show)}>Put back</button>}
                  </span>
                </li>
              )
            })}
          </ul>
          <div className="row tight">
            <button className="btn small" onClick={() => void loadPack()}>Load a sound pack…</button>
            {custom && <button className="btn ghost small" onClick={() => void window.readyup.soundClear(null).then((p) => { show(p); setNote("LevelUp's own sounds are back.") })}>Use LevelUp's sounds</button>}
          </div>
          {note && <p className="fine" role="status">{note}</p>}
          <p className="fine">WAV, MP3, OGG or FLAC, up to 3 MB each. Loud files are turned down to match. Up to four take turns in one moment. Your sounds stay on this PC.</p>
        </div>
      </details>
    </div>
  )
}
