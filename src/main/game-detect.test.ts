import { describe, expect, it } from 'vitest'
import { mergeDetected, regValues } from './game-detect'

describe('game detection glue', () => {
  it('reads values from reg.exe output', () => {
    const out = 'HKEY_LOCAL_MACHINE\\...\\Overwatch\r\n    DisplayName    REG_SZ    Overwatch\r\n\r\nHKEY_LOCAL_MACHINE\\...\\X\r\n    DisplayName    REG_SZ    Battle.net\r\n'
    expect(regValues(out, 'DisplayName')).toEqual(['Overwatch', 'Battle.net'])
  })

  it('adds only games the person doesn\'t already have', () => {
    let n = 0
    const r = mergeDetected(
      [{ id: 'a', name: 'Overwatch 2 (Steam)', kind: 'url', target: 'steam://rungameid/2357570' }],
      [
        { key: 'overwatch2', name: 'Overwatch 2', kind: 'url', target: 'battlenet://Pro', via: 'Battle.net' },
        { key: 'marvel_rivals', name: 'Marvel Rivals', kind: 'url', target: 'steam://rungameid/2767030', via: 'Steam' }
      ],
      () => `id${++n}`
    )
    expect(r.added).toEqual(['Marvel Rivals'])
    expect(r.games.map((g) => g.id)).toEqual(['a', 'id1'])
  })
})
