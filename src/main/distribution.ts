/**
 * How this copy of LevelUp was installed. It decides who handles updates and starting with Windows.
 *
 * - `store`: the Microsoft Store package. The Store signs it, updates it and owns "start with Windows"
 *   (a startup task in the package manifest that you switch in Windows Settings → Apps → Startup).
 * - `installer`: the GitHub installer. LevelUp updates itself from GitHub Releases and registers its own sign-in start.
 * - `source`: a development build or a test run. Nothing to update, nothing to register.
 */
export type Distribution = 'store' | 'installer' | 'source'

export interface DistributionFacts {
  platform: string
  packaged: boolean
  /** Electron's `process.windowsStore`: true inside an MSIX/AppX package. */
  windowsStore: boolean | undefined
  /** End-to-end tests pretend to be one or the other. */
  e2e?: Distribution
}

export function detectDistribution(f: DistributionFacts): Distribution {
  if (f.e2e) return f.e2e
  if (f.platform !== 'win32' || !f.packaged) return 'source'
  return f.windowsStore === true ? 'store' : 'installer'
}

/**
 * The Store package starts with Windows through its manifest startup task, which LevelUp can't switch off itself.
 * So the user's own choice ("Only when I open it") is kept by leaving at once when that startup launch happens.
 * Windows Settings → Apps → Startup can also stop the launch altogether.
 */
export function leaveAtStartupLaunch(f: { distribution: Distribution; startedHidden: boolean; autoStart: boolean; onboarded: boolean }): boolean {
  return f.distribution === 'store' && f.startedHidden && f.onboarded && !f.autoStart
}

/** Windows Settings page where Store apps are switched on or off for sign-in. */
export const STARTUP_SETTINGS_URI = 'ms-settings:startupapps'
