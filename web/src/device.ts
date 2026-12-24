/** Shared by the home page and /get/: which device this is, which installer fits it, and getting the link to a PC. */
export type Device = 'windows' | 'phone' | 'other'
export type Arch = 'x64' | 'arm64'

export const GET_URL = 'https://cvree.github.io/LevelUp/get/'
/** On the /get/ address, this asks the page to start the download when it opens. */
export const START = '#download'
export const installer = (arch: Arch): string => `https://github.com/cvree/LevelUp/releases/latest/download/LevelUp-Setup-${arch}.exe`

interface Uach { getHighEntropyValues?(hints: string[]): Promise<{ architecture?: string }> }
type Nav = Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { userAgentData?: Uach }

export function deviceOf(nav: Nav): Device {
  const ua = nav.userAgent
  // Windows first: a touch laptop is still a PC.
  if (/Windows NT/.test(ua)) return 'windows'
  // iPads say they're Macs. No Mac has a touch screen.
  if (/Android|iPhone|iPad|iPod|Mobile/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)) return 'phone'
  return 'other'
}

/** Chrome and Edge know the processor. Firefox doesn't say, so it gets x64 and the page keeps the other link in view. */
export async function archOf(nav: Nav): Promise<Arch> {
  try {
    const v = await nav.userAgentData?.getHighEntropyValues?.(['architecture'])
    return v?.architecture === 'arm' ? 'arm64' : 'x64'
  } catch {
    return 'x64'
  }
}

export type Sent = 'shared' | 'copied' | 'closed' | 'failed'

/** Call from a click. The share sheet where there is one, then the clipboard. "failed" means: show the address. */
export async function sendLink(): Promise<Sent> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'LevelUp for Windows', url: GET_URL })
      return 'shared'
    } catch (e) {
      // They closed the sheet: that's an answer. Anything else (some in-app browsers) falls through to copying.
      if (e instanceof DOMException && e.name === 'AbortError') return 'closed'
    }
  }
  try {
    await navigator.clipboard.writeText(GET_URL)
    return 'copied'
  } catch {
    return 'failed'
  }
}
