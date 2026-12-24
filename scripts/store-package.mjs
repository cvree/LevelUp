// Builds the Microsoft Store package: LevelUp-Store-x64.msix and -arm64.msix, bundled into LevelUp-Store.msixbundle,
// wrapped as LevelUp-Store.msixupload (what Partner Center and the msstore CLI take). The Store signs it after upload,
// so it carries no certificate here and costs nothing.
//
// Usage (Windows, after `npm run build`): node scripts/store-package.mjs
// Identity comes from Partner Center → your app → Product identity. These values are public (they're printed in every
// Store package), so they live in build/store-identity.json; environment variables of the same meaning override it:
//   STORE_IDENTITY_NAME   Package/Identity/Name            e.g. 12345YourName.LevelUp
//   STORE_PUBLISHER       Package/Identity/Publisher       e.g. CN=1A2B3C4D-....
//   STORE_PUBLISHER_NAME  Package/Properties/PublisherDisplayName   e.g. Your Name
// With any of them missing it prints why and exits 0, so a release without Store setup still ships the installers.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Checks the Partner Center identity. Returns the values, or the reason they can't be used.
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: true, identityName: string, publisher: string, publisherName: string } | { ok: false, reason: string }}
 */
export function storeIdentity(env) {
  const identityName = (env.STORE_IDENTITY_NAME ?? '').trim()
  const publisher = (env.STORE_PUBLISHER ?? '').trim()
  const publisherName = (env.STORE_PUBLISHER_NAME ?? '').trim()
  const missing = [
    !identityName && 'STORE_IDENTITY_NAME',
    !publisher && 'STORE_PUBLISHER',
    !publisherName && 'STORE_PUBLISHER_NAME'
  ].filter(Boolean)
  if (missing.length) return { ok: false, reason: `Store package skipped: ${missing.join(', ')} not set yet (Partner Center → Product identity → build/store-identity.json).` }
  // Package identity names: 3–50 letters, digits, dots and dashes (Partner Center gives one like 12345Name.LevelUp).
  if (!/^[A-Za-z0-9.-]{3,50}$/.test(identityName)) return { ok: false, reason: `STORE_IDENTITY_NAME "${identityName}" doesn't look like Partner Center's Package/Identity/Name.` }
  if (!/^CN=\S/.test(publisher)) return { ok: false, reason: 'STORE_PUBLISHER must be the full Package/Identity/Publisher value, starting with CN=.' }
  return { ok: true, identityName, publisher, publisherName }
}

/**
 * build/store-identity.json ({ identityName, publisher, publisherName }) as the same keys as the environment.
 * Environment values win, so CI can build a throwaway test identity.
 * @param {Record<string, string | undefined>} env
 * @param {unknown} file
 * @returns {Record<string, string | undefined>}
 */
export function withIdentityFile(env, file) {
  const f = file && typeof file === 'object' ? /** @type {Record<string, unknown>} */ (file) : {}
  const str = (v) => (typeof v === 'string' && v.trim() ? v : undefined)
  return {
    ...env,
    STORE_IDENTITY_NAME: str(env.STORE_IDENTITY_NAME) ?? str(f.identityName),
    STORE_PUBLISHER: str(env.STORE_PUBLISHER) ?? str(f.publisher),
    STORE_PUBLISHER_NAME: str(env.STORE_PUBLISHER_NAME) ?? str(f.publisherName)
  }
}

/** Finds makeappx.exe in the newest installed Windows SDK. */
function findMakeAppx() {
  const root = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin'
  const versions = existsSync(root) ? readdirSync(root).filter((d) => /^10\.\d+\.\d+\.\d+$/.test(d)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : []
  for (const v of versions.reverse()) {
    const exe = join(root, v, 'x64', 'makeappx.exe')
    if (existsSync(exe)) return exe
  }
  throw new Error('makeappx.exe not found: install the Windows 10/11 SDK.')
}

function main() {
  const file = join('build', 'store-identity.json')
  const id = storeIdentity(withIdentityFile(process.env, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null))
  if (!id.ok) {
    console.log(`::notice::${id.reason}`)
    return
  }
  const out = 'release'
  const builder = join('node_modules', 'electron-builder', 'cli.js')
  for (const arch of ['x64', 'arm64']) {
    execFileSync(process.execPath, [builder, '--win', 'appx', `--${arch}`, '--publish', 'never',
      `--config.appx.identityName=${id.identityName}`,
      `--config.appx.publisher=${id.publisher}`,
      `--config.appx.publisherDisplayName=${id.publisherName}`
    ], { stdio: 'inherit' })
    const built = join(out, `LevelUp-Store-${arch}.appx`)
    if (!existsSync(built)) throw new Error(`${built} is missing`)
    renameSync(built, join(out, `LevelUp-Store-${arch}.msix`))
  }
  // One bundle holds both architectures; the Store hands each PC the right one.
  const bundleDir = join(out, 'store-bundle')
  rmSync(bundleDir, { recursive: true, force: true })
  mkdirSync(bundleDir)
  for (const arch of ['x64', 'arm64']) renameSync(join(out, `LevelUp-Store-${arch}.msix`), join(bundleDir, `LevelUp-Store-${arch}.msix`))
  const bundle = join(out, 'LevelUp-Store.msixbundle')
  execFileSync(findMakeAppx(), ['bundle', '/o', '/d', bundleDir, '/p', bundle], { stdio: 'inherit' })
  // .msixupload is a zip with the bundle inside: the format Partner Center and `msstore publish -i` expect.
  const zip = join(out, 'LevelUp-Store.zip')
  rmSync(zip, { force: true })
  // Windows' own tar (bsdtar) writes zip files; Git Bash's GNU tar earlier on PATH can't.
  execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', out, 'LevelUp-Store.msixbundle'], { stdio: 'inherit' })
  renameSync(zip, join(out, 'LevelUp-Store.msixupload'))
  console.log(`Store package ready: ${bundle} and ${join(out, 'LevelUp-Store.msixupload')}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
