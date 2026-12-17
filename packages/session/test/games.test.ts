import { describe, expect, it } from 'vitest'
import { detectInstalled, gameKeyFor, parseSteamLibraries, runningGame, steamAppIdFromManifest, urlFromShortcutFile } from '../src/games'

describe('known games', () => {
  it('finds a running game from the process list, case-insensitively', () => {
    expect(runningGame(['explorer.exe', 'VALORANT-Win64-Shipping.exe'])?.key).toBe('valorant')
    expect(runningGame(['overwatch.exe'])?.name).toBe('Overwatch 2')
    expect(runningGame(['Marvel-Win64-Shipping.exe'])?.key).toBe('marvel_rivals')
    expect(runningGame(['chrome.exe', 'code.exe'])).toBeNull()
  })

  it('recognises saved games by link or name', () => {
    expect(gameKeyFor({ name: 'Rivals', target: 'steam://rungameid/2767030' })).toBe('marvel_rivals')
    expect(gameKeyFor({ name: 'OW', target: 'battlenet://Pro' })).toBe('overwatch2')
    expect(gameKeyFor({ name: 'VALORANT', target: 'C:\\x\\VALORANT.lnk' })).toBe('valorant')
    expect(gameKeyFor({ name: 'Notepad', target: 'C:\\notepad.exe' })).toBeNull()
  })

  it('detects cv\'s three games from Steam, a Riot shortcut and Battle.net', () => {
    const found = detectInstalled({
      steamAppIds: [2767030, 440],
      shortcuts: [
        { name: 'VALORANT', path: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Riot Games\\VALORANT.lnk' },
        { name: 'Notepad', path: 'C:\\x\\Notepad.lnk' }
      ],
      installedNames: ['Overwatch', 'Battle.net', 'Riot Vanguard']
    })
    expect(found).toEqual([
      { key: 'overwatch2', name: 'Overwatch 2', kind: 'url', target: 'battlenet://Pro', via: 'Battle.net' },
      { key: 'valorant', name: 'VALORANT', kind: 'file', target: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Riot Games\\VALORANT.lnk', via: 'Shortcut' },
      { key: 'marvel_rivals', name: 'Marvel Rivals', kind: 'url', target: 'steam://rungameid/2767030', via: 'Steam' }
    ])
  })

  it('prefers Steam over Battle.net, and uses the link inside a launcher .url shortcut', () => {
    const found = detectInstalled({
      steamAppIds: [2357570],
      shortcuts: [{ name: 'Fortnite', path: 'C:\\Users\\cv\\Desktop\\Fortnite.url', url: 'com.epicgames.launcher://apps/fn%3A4fe75bbc5a674f4f9b356b5c90567da5%3AFortnite?action=launch&silent=true' }],
      installedNames: ['Overwatch']
    })
    expect(found.map((g) => [g.key, g.via])).toEqual([['overwatch2', 'Steam'], ['fortnite', 'Shortcut']])
  })

  it('finds nothing on a PC with no games', () => {
    expect(detectInstalled({ steamAppIds: [], shortcuts: [], installedNames: [] })).toEqual([])
  })

  it('reads Steam library folders, manifests and .url links', () => {
    const vdf = '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"D:\\\\SteamLibrary"\n\t}\n}'
    expect(parseSteamLibraries(vdf)).toEqual(['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary'])
    expect(steamAppIdFromManifest('appmanifest_2767030.acf')).toBe(2767030)
    expect(steamAppIdFromManifest('libraryfolders.vdf')).toBeNull()
    expect(urlFromShortcutFile('[InternetShortcut]\r\nIDList=\r\nURL=steam://rungameid/730\r\nIconIndex=0')).toBe('steam://rungameid/730')
  })
})
