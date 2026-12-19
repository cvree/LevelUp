import { session } from 'electron'
import { NsisUpdater } from 'electron-updater'
import type { UpdateEngine, UpdateEngineEvents } from './updater'
import { isUpdateHost } from './updater'

/** electron-updater's own session (it makes its requests there, never in the app's). */
const UPDATER_PARTITION = 'electron-updater'

/**
 * The real engine: electron-updater reading GitHub Releases (the feed in app-update.yml, written by electron-builder).
 * Its session may reach only UPDATE_HOSTS; anything else is cancelled and logged.
 * ARM PCs read `arm64.yml` (the release workflow builds a separate arm64 installer with that channel).
 */
export function createElectronEngine(e: UpdateEngineEvents, onBlocked: (url: string) => void): UpdateEngine {
  session.fromPartition(UPDATER_PARTITION, { cache: false }).webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    if (isUpdateHost(details.url)) return callback({})
    onBlocked(details.url.slice(0, 200))
    callback({ cancel: true })
  })
  const u = new NsisUpdater()
  u.logger = null
  u.autoDownload = true
  u.allowPrerelease = false
  u.fullChangelog = false
  if (process.arch === 'arm64') u.channel = 'arm64'
  // Setting a channel allows downgrades; never go backwards.
  u.allowDowngrade = false
  u.on('checking-for-update', () => e.checking())
  u.on('update-available', (info) => e.available(info.version))
  u.on('update-not-available', () => e.none())
  u.on('download-progress', (p) => e.progress(p.percent))
  u.on('update-downloaded', (info) => e.downloaded(info.version))
  u.on('error', (err) => e.error(err instanceof Error ? err.message : String(err)))
  return {
    check: () => { u.checkForUpdates().catch((err: unknown) => e.error(err instanceof Error ? err.message : String(err))) },
    install: () => u.quitAndInstall(true, true),
    setInstallOnQuit: (on) => { u.autoInstallOnAppQuit = on }
  }
}

/**
 * End-to-end tests: a pretend GitHub. READYUP_E2E_UPDATE is "ready:<version>", "none" or "offline".
 * Installing records an event instead of quitting.
 */
export function createFakeEngine(mode: string, e: UpdateEngineEvents, onInstall: () => void): UpdateEngine {
  return {
    check: () => {
      e.checking()
      setTimeout(() => {
        if (mode.startsWith('ready:')) {
          const v = mode.slice('ready:'.length)
          e.available(v)
          setTimeout(() => e.progress(40), 100)
          setTimeout(() => e.downloaded(v), 250)
        } else if (mode === 'offline') e.error('net::ERR_INTERNET_DISCONNECTED')
        else e.none()
      }, 150)
    },
    install: onInstall,
    setInstallOnQuit: () => {}
  }
}
