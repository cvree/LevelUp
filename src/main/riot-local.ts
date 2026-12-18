import { readFileSync } from 'node:fs'
import { request } from 'node:https'
import { join } from 'node:path'
import { valorantPhase, type MatchPhase } from '@readyup/session'

/**
 * VALORANT's match phase from the Riot Client running on this PC. The client serves a small API on 127.0.0.1 with a
 * password it writes to a lockfile; LevelUp reads your own presence (menus, agent select, in a match) and nothing
 * else. Loopback only, so nothing leaves the PC. The client uses a self-signed certificate, which is accepted for
 * this one loopback request and nowhere else.
 */
export interface Lockfile { port: number; password: string }

export function parseLockfile(text: string): Lockfile | null {
  const parts = text.trim().split(':')
  const port = Number(parts[2])
  const password = parts[3]
  return parts.length >= 5 && Number.isInteger(port) && port > 0 && port < 65536 && password ? { port, password } : null
}

export function lockfilePath(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Riot Games', 'Riot Client', 'Config', 'lockfile') : null
}

function getJson(lock: Lockfile, path: string): Promise<unknown> {
  return new Promise((resolve) => {
    const req = request({
      host: '127.0.0.1', port: lock.port, path, method: 'GET', timeout: 2000,
      auth: `riot:${lock.password}`,
      rejectUnauthorized: false // the Riot Client's own self-signed certificate, loopback only
    }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => { if (body.length < 1_000_000) body += c })
      res.on('end', () => { try { resolve(JSON.parse(body)) } catch { resolve(null) } })
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
    req.end()
  })
}

/** Your own VALORANT presence, decoded, from a presences list. */
export function ownValorantPrivate(presences: unknown, puuid: string): unknown {
  const list = (presences as { presences?: Array<{ puuid?: string; product?: string; private?: string }> } | null)?.presences
  const me = list?.find((p) => p.puuid === puuid && p.product === 'valorant')
  if (!me?.private) return null
  try { return JSON.parse(Buffer.from(me.private, 'base64').toString('utf8')) } catch { return null }
}

export async function valorantMatchPhase(file = lockfilePath()): Promise<MatchPhase | null> {
  if (!file) return null
  let lock: Lockfile | null
  try { lock = parseLockfile(readFileSync(file, 'utf8')) } catch { return null }
  if (!lock) return null
  const session = (await getJson(lock, '/chat/v1/session')) as { puuid?: string } | null
  if (!session?.puuid) return null
  return valorantPhase(ownValorantPrivate(await getJson(lock, '/chat/v4/presences'), session.puuid))
}
