import { describe, expect, it } from 'vitest'
import { ownValorantPrivate, parseLockfile } from './riot-local'

describe('Riot Client local presence', () => {
  it('parses the lockfile', () => {
    expect(parseLockfile('Riot Client:1234:51234:s3cret:https')).toEqual({ port: 51234, password: 's3cret' })
    expect(parseLockfile('garbage')).toBeNull()
  })
  it('decodes only your own VALORANT presence', () => {
    const enc = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64')
    const list = { presences: [
      { puuid: 'friend', product: 'valorant', private: enc({ matchPresenceData: { sessionLoopState: 'INGAME' } }) },
      { puuid: 'me', product: 'league_of_legends', private: enc({}) },
      { puuid: 'me', product: 'valorant', private: enc({ matchPresenceData: { sessionLoopState: 'MENUS' } }) }
    ] }
    expect(ownValorantPrivate(list, 'me')).toEqual({ matchPresenceData: { sessionLoopState: 'MENUS' } })
    expect(ownValorantPrivate(list, 'nobody')).toBeNull()
  })
})
