/**
 * One-click launcher links for the games Ready Up is built around. These are the public links the
 * launchers themselves register; Ready Up doesn't scan the PC or guess where anything is installed.
 * The person chooses one, sees the exact link, and can test it before relying on it.
 */
export interface GamePreset {
  key: string
  name: string
  /** Which launcher the link opens, shown on the button. */
  via: string
  target: string
  /** Shown after adding, when the link opens the launcher rather than the game itself. */
  note?: string
}

export const GAME_PRESETS: readonly GamePreset[] = [
  { key: 'ow2-bnet', name: 'Overwatch 2', via: 'Battle.net', target: 'battlenet://Pro', note: 'Battle.net opens on Overwatch 2. Press Play there.' },
  { key: 'ow2-steam', name: 'Overwatch 2', via: 'Steam', target: 'steam://rungameid/2357570' },
  { key: 'rivals-steam', name: 'Marvel Rivals', via: 'Steam', target: 'steam://rungameid/2767030' }
]
