import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'

// From a download button on the site to the installer: on a Windows PC, a phone, a Mac, and without JavaScript.
const ROOT = join(process.cwd(), 'dist/site')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const LINK = 'https://cvree.github.io/LevelUp/get/'
let server: Server
let base = ''

test.beforeAll(async () => {
  execFileSync(process.execPath, ['scripts/build-site.mjs'], { stdio: 'pipe' })
  server = createServer((req, res) => {
    let file = normalize(join(ROOT, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)))
    if (file.startsWith(ROOT) && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!file.startsWith(ROOT) || !existsSync(file)) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => void server.close())

interface Visitor { ua: string; touch?: number; arch?: string; share?: 'works' | 'closed' | 'refused'; clipboard?: boolean }
interface Seen { page: Page; outside: string[]; sent: () => Promise<string[]>; close: () => Promise<void> }

/** Opens a page as that visitor. Requests that leave the site are noted and answered with a tiny pretend file, like GitHub's, that's dropped. */
async function visit(path: string, v: Visitor): Promise<Seen> {
  const app = await electron.launch({
    args: ['e2e/fixtures/site-window.mjs'],
    env: { ...process.env, SITE_URL: 'about:blank', SITE_USER_DATA: mkdtempSync(join(tmpdir(), 'levelup-get-')) } as Record<string, string>
  })
  await app.evaluate(({ session }) => void session.defaultSession.on('will-download', (e) => e.preventDefault()))
  const page = await app.firstWindow()
  const outside: string[] = []
  await page.route((u) => u.origin !== base, (r) => {
    outside.push(r.request().url())
    return r.fulfill({ headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="setup.exe"' }, body: 'x' })
  })
  await page.addInitScript((who: Visitor) => {
    const sent: string[] = []
    const set = (k: string, value: unknown): void => void Object.defineProperty(navigator, k, { value, configurable: true })
    Object.assign(window, { sent })
    set('userAgent', who.ua)
    set('maxTouchPoints', who.touch ?? 0)
    set('userAgentData', who.arch ? { getHighEntropyValues: async () => ({ architecture: who.arch }) } : undefined)
    set('share', who.share && (async (d: ShareData) => {
      if (who.share !== 'works') throw new DOMException('no', who.share === 'closed' ? 'AbortError' : 'NotAllowedError')
      sent.push(`share ${d.url}`)
    }))
    set('clipboard', { writeText: async (t: string) => { if (who.clipboard === false) throw new Error('no'); sent.push(`copy ${t}`) } })
  }, v)
  await page.goto(base + path)
  // On a busy machine the page can load before Electron takes the init script, and then it's a plain PC. Load it again as the visitor.
  if (!(await page.evaluate(() => 'sent' in window))) await page.reload()
  expect(await page.evaluate(() => navigator.userAgent)).toBe(v.ua)
  return { page, outside, sent: () => page.evaluate(() => (window as unknown as { sent: string[] }).sent), close: () => app.close() }
}

async function audit(page: Page): Promise<string[]> {
  await page.evaluate(readFileSync('node_modules/axe-core/axe.min.js', 'utf8'))
  return page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run(o: object): Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa'] })
    return r.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('Windows: a home page button starts the right download once and shows what to press', async () => {
  const { page, outside, close } = await visit('/', { ua: WINDOWS, arch: 'arm' })
  try {
    await page.locator('#slot-play a').click()
    await expect(page.getByRole('heading', { name: 'It\'s on its way' })).toBeFocused()
    await expect.poll(() => outside).toEqual([expect.stringMatching(/latest\/download\/LevelUp-Setup-arm64\.exe$/)])
    await expect(page.locator('#steps [data-filename]').first()).toHaveText('LevelUp-Setup-arm64.exe')
    await expect(page.getByRole('heading', { name: 'Press More info' })).toBeInViewport()
    await expect(page.getByRole('heading', { name: 'Press Run anyway' })).toBeInViewport()
    expect(await audit(page)).toEqual([])
    // A refresh doesn't download it again.
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Get LevelUp' })).toBeVisible()
    expect(outside).toHaveLength(1)
  } finally {
    await close()
  }
})

test('Windows: /get/ asks nobody for anything until the button is pressed, and answers the snags', async () => {
  const { page, outside, close } = await visit('/get/', { ua: WINDOWS, arch: 'x86' })
  try {
    await expect(page.locator('#download')).toHaveAttribute('href', /x64\.exe$/)
    await expect(page.locator('#other')).toHaveAttribute('href', /arm64\.exe$/)
    await page.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)))
    expect(await audit(page)).toEqual([])
    await page.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = false)))
    await page.getByRole('link', { name: 'Browser holding it back?' }).click()
    await expect(page.getByText('Keep anyway')).toBeVisible()
    expect(outside).toEqual([])
    await page.locator('#other').click()
    await expect(page.getByRole('heading', { name: 'It\'s on its way' })).toBeVisible()
    await expect(page.locator('pre')).toContainText('LevelUp-Setup-arm64.exe')
    await expect.poll(() => outside).toHaveLength(1)
    // "Download again" repeats the one they chose.
    await expect(page.locator('#download')).toHaveAttribute('href', /arm64\.exe$/)
    await expect(page.locator('#other')).toHaveAttribute('href', /x64\.exe$/)
  } finally {
    await close()
  }
})

test('phone: the buttons share the link, copy it, or show an address to type', async () => {
  for (const [v, want] of [[{ share: 'works' }, `share ${LINK}`], [{}, `copy ${LINK}`], [{ share: 'refused' }, `copy ${LINK}`]] as const) {
    const { page, sent, close } = await visit('/', { ua: IPHONE, touch: 5, ...v })
    try {
      const button = page.locator('#slot-play a')
      await expect(button).toHaveText('Send it to your PC')
      await button.click()
      await expect.poll(sent).toEqual([want])
      if (want.startsWith('copy')) await expect(button).toHaveText(/Link copied/)
    } finally {
      await close()
    }
  }
  const { page, outside, close } = await visit('/', { ua: IPHONE, touch: 5, clipboard: false })
  try {
    await page.locator('#slot-play a').click()
    await expect(page.getByRole('heading', { name: 'Send it to your PC' })).toBeVisible()
    const act = page.locator('[data-for="phone"]')
    await expect(act.locator('[data-address]')).toHaveText('cvree.github.io/LevelUp/get')
    await act.getByRole('button', { name: 'Send the link' }).click()
    await expect(act.getByRole('status')).toHaveText(/Type the address below/)
    expect(await audit(page)).toEqual([])
    expect(outside).toEqual([])
  } finally {
    await close()
  }
})

test('an iPad that says it is a Mac gets the phone version, and closing the share sheet is fine', async () => {
  const { page, sent, close } = await visit('/get/', { ua: MAC, touch: 5, share: 'closed' })
  try {
    await page.getByRole('button', { name: 'Send the link' }).click()
    await page.waitForTimeout(200)
    expect(await sent()).toEqual([])
    await expect(page.locator('[data-for="phone"] [data-said]')).toHaveText('')
  } finally {
    await close()
  }
})

test('Mac: says it is Windows only, and never downloads by surprise', async () => {
  const { page, outside, sent, close } = await visit('/', { ua: MAC })
  try {
    await page.locator('#slot-play a').click()
    await expect(page.getByRole('heading', { name: 'Windows only' })).toBeVisible()
    await page.getByRole('button', { name: 'Copy the link' }).click()
    await expect(page.locator('[data-for="other"]').getByRole('status')).toHaveText(/Link copied/)
    expect(await sent()).toEqual([`copy ${LINK}`])
    expect(await audit(page)).toEqual([])
    expect(outside).toEqual([])
  } finally {
    await close()
  }
})

test('without JavaScript the links are plain downloads, and every local link exists', async () => {
  const html = await (await fetch(`${base}/get/`)).text()
  const buttons = [...html.matchAll(/id="(?:download|other)"[^>]*href="([^"]+)"/g)].map((m) => m[1])
  expect(buttons).toEqual(['x64', 'arm64'].map((a) => `https://github.com/cvree/LevelUp/releases/latest/download/LevelUp-Setup-${a}.exe`))
  for (const [, ref] of html.matchAll(/(?:href|src)="(\.[^"]+)"/g)) expect((await fetch(new URL(ref!, `${base}/get/`))).status, ref).toBe(200)
  const home = await (await fetch(`${base}/`)).text()
  for (const [a] of home.matchAll(/<a[^>]*data-download[^>]*>/g)) expect(a).toMatch(/LevelUp-Setup-x64\.exe"/)
})
