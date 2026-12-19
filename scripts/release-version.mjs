// Picks the version for a one-click release (Actions → Release → Run workflow).
// Usage: node scripts/release-version.mjs <patch|minor|major>   (reads package.json and git tags, prints the version)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/

/** @param {string} v */
function parse(v) {
  const m = SEMVER.exec(v)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** @param {number[]} a @param {number[]} b */
function cmp(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/**
 * The next release version. package.json's version ships as is if it was never released (the first release);
 * otherwise the newest of package.json and the released tags is bumped.
 * @param {string} pkgVersion
 * @param {string[]} tags git tags, like "v0.3.0"
 * @param {'patch' | 'minor' | 'major'} bump
 * @returns {string}
 */
export function nextVersion(pkgVersion, tags, bump) {
  const pkg = parse(pkgVersion)
  if (!pkg) throw new Error(`package.json version "${pkgVersion}" isn't plain x.y.z`)
  const released = tags.map((t) => parse(t.replace(/^v/, ''))).filter((x) => x !== null)
  if (!released.some((r) => cmp(r, pkg) >= 0)) return pkg.join('.')
  const top = released.reduce((a, b) => (cmp(a, b) >= 0 ? a : b))
  if (bump === 'major') return `${top[0] + 1}.0.0`
  if (bump === 'minor') return `${top[0]}.${top[1] + 1}.0`
  return `${top[0]}.${top[1]}.${top[2] + 1}`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const bump = process.argv[2] ?? 'patch'
  if (bump !== 'patch' && bump !== 'minor' && bump !== 'major') throw new Error(`Unknown bump "${bump}"`)
  const pkgVersion = JSON.parse(readFileSync('package.json', 'utf8')).version
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' }).split('\n').map((t) => t.trim()).filter(Boolean)
  process.stdout.write(nextVersion(pkgVersion, tags, bump))
}
