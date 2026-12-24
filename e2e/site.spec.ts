import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'

// The public site as it deploys: the home page and the Rep Lab at /try/, served from dist/site.
const ROOT = join(process.cwd(), 'dist/site')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2'
}
let server: Server
let base = ''
const asked: string[] = []

test.beforeAll(async () => {
  execFileSync(process.execPath, ['scripts/build-site.mjs'], { stdio: 'pipe' })
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    asked.push(path)
    let file = normalize(join(ROOT, path))
    if (file.startsWith(ROOT) && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!file.startsWith(ROOT) || !existsSync(file)) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => void server.close())

async function open(path: string): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const app = await electron.launch({
    args: ['e2e/fixtures/site-window.mjs'],
    env: { ...process.env, SITE_URL: base + path, SITE_USER_DATA: mkdtempSync(join(tmpdir(), 'levelup-site-')) } as Record<string, string>
  })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForLoadState('load')
  return { page, errors, close: () => app.close() }
}

async function audit(page: Page): Promise<string[]> {
  await page.evaluate(readFileSync('node_modules/axe-core/axe.min.js', 'utf8'))
  return page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run(o: object): Promise<{ violations: Array<{ id: string; impact: string; nodes: Array<{ target: string[] }> }> }> } }).axe
      .run({ runOnly: ['wcag2a', 'wcag2aa'] })
    return r.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  })
}

test('Rep Lab: the real counter runs in the browser, by trick, by keyboard and by camera', async () => {
  const { page, errors, close } = await open('/try/')
  try {
    await expect(page.locator('#s-us')).toHaveText('1')
    await page.getByRole('button', { name: /Sagging hips/ }).click()
    await expect(page.locator('#say')).toHaveText(/Lift your hips/)
    await expect(page.locator('#s-simple')).toHaveText('2')
    await expect(page.locator('#s-us')).toHaveText('0')
    expect(await audit(page)).toEqual([])

    // You drive: down and up with the arrow key is one rep.
    await page.getByRole('button', { name: 'Do the push-ups yourself' }).click()
    await page.waitForTimeout(900)
    await page.keyboard.down('ArrowDown')
    await page.waitForTimeout(900)
    await page.keyboard.up('ArrowDown')
    await expect(page.locator('#s-us')).toHaveText('1')

    // Nothing heavy loads until the camera is asked for. The fake camera shows nobody, and the page says so.
    expect(asked.filter((p) => p.includes('mediapipe'))).toEqual([])
    await page.getByRole('button', { name: 'Count me with my camera' }).click()
    await expect(page.locator('#say')).toContainText('Step into view', { timeout: 60_000 })
    await page.getByRole('button', { name: 'Turn my camera off' }).click()
    expect(await page.evaluate(() => (document.getElementById('video') as HTMLVideoElement).srcObject)).toBeNull()
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('Rep Lab camera: where workers have no WebGL it tracks on the page, and where nothing works it says so', async () => {
  const noWebgl = (alsoOnPage: boolean): void => {
    OffscreenCanvas.prototype.getContext = (() => null) as unknown as OffscreenCanvas['getContext']
    if (!alsoOnPage) return
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, o?: unknown) => RenderingContext | null
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, o?: unknown) {
      return type === '2d' ? real.call(this, type, o) : null
    } as HTMLCanvasElement['getContext']
  }
  // Safari 16: the model used to load in the worker, then fail on every frame without a word.
  const { page, errors, close } = await open('/try/')
  try {
    await page.evaluate(noWebgl, false)
    asked.length = 0
    await page.getByRole('button', { name: 'Count me with my camera' }).click()
    await expect(page.locator('#say')).toContainText('Step into view', { timeout: 60_000 })
    expect(asked.some((p) => p.endsWith('vision_wasm_internal.wasm'))).toBe(true)
    expect(asked.some((p) => p.endsWith('vision_wasm_module_internal.wasm'))).toBe(false)
    await page.waitForTimeout(1500)
    await expect(page.locator('#card')).toBeHidden()

    // Off and on again keeps working.
    await page.getByRole('button', { name: 'Turn my camera off' }).click()
    await page.getByRole('button', { name: 'Count me with my camera' }).click()
    await expect(page.locator('#card')).toBeHidden()
    await expect(page.locator('#say')).toContainText('Step into view')
    expect(errors).toEqual([])

    // Off, on, off while the browser is still asking: no camera stays on behind the page's back.
    await page.reload()
    await page.evaluate(() => {
      const w = window as unknown as { streams: MediaStream[]; allow: () => void }
      w.streams = []
      const asking = new Promise<void>((r) => { w.allow = r })
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (c) => {
        await asking
        const s = await real(c)
        w.streams.push(s)
        return s
      }
    })
    for (const name of ['Count me with my camera', 'Turn my camera off', 'Count me with my camera', 'Turn my camera off']) await page.getByRole('button', { name }).click()
    await page.evaluate(() => (window as unknown as { allow: () => void }).allow())
    await expect.poll(() => page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams.map((s) => s.getTracks()[0]!.readyState))).toEqual(['ended', 'ended'])
    await expect(page.locator('#card')).toBeHidden()

    await page.reload()
    await page.evaluate(noWebgl, true)
    await page.getByRole('button', { name: 'Count me with my camera' }).click()
    await expect(page.getByRole('heading', { name: 'The tracker couldn\'t start' })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused()
  } finally {
    await close()
  }
})

test('home page: three push-ups in the hero are judged by the real counter, then READY', async () => {
  const { page, errors, close } = await open('/')
  const rep = async (ms: number): Promise<void> => {
    await page.keyboard.down('Space')
    await page.waitForTimeout(ms)
    await page.keyboard.up('Space')
    await page.waitForTimeout(900)
  }
  try {
    expect(await audit(page)).toEqual([])
    // The download never waits for push-ups. On Windows the link also starts it.
    await expect(page.locator('#slot-play a')).toHaveAttribute('href', /^\.\/get\/(#download)?$/)
    await page.locator('#hold').focus()
    await rep(150)
    await expect(page.locator('#hero-say')).toHaveText(/Go a little lower/)
    await expect(page.locator('#hero-n')).toHaveText('0')
    for (let i = 1; i <= 3; i++) {
      await rep(900)
      await expect(page.locator('#hero-n')).toHaveText(String(i))
    }
    await expect(page.getByRole('heading', { name: 'READY.' })).toBeFocused()
    await expect(page.locator('#ready-line')).toContainText('One didn\'t count')
    await page.waitForTimeout(700)
    expect(await audit(page)).toEqual([])
    await page.getByRole('button', { name: 'Go again' }).click()
    await expect(page.locator('#hero-n')).toHaveText('0')
    await expect(page.locator('#hold')).toBeFocused()
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('home page: tricks, match endings and the season sliders all answer', async () => {
  const { page, errors, close } = await open('/')
  try {
    const curls = page.locator('#tricks tr', { hasText: 'Arm curls' })
    await curls.getByRole('button').click()
    await expect(page.locator('#lesson')).toContainText('you\'re standing', { timeout: 20_000 })
    await expect(curls.locator('.simple')).toHaveText('5')
    await expect(curls.locator('.ours')).toHaveText('0')

    const widget = page.frameLocator('#widget')
    await page.getByRole('button', { name: 'We lost and I skipped the set' }).click()
    await page.locator('#widget').scrollIntoViewIfNeeded()
    await expect(widget.locator('#phase')).toHaveText('TILT TAX')
    await expect(widget.locator('#alertText')).toHaveText('DODGED')
    await expect(page.locator('#beats')).toContainText('−15 SR')
    await page.getByRole('button', { name: 'We won', exact: true }).click()
    await expect(widget.locator('#alertText')).toHaveText('FLAWLESS', { timeout: 10_000 })

    await page.locator('#show').fill('60')
    await page.locator('#miss').fill('14')
    await expect(page.locator('#season-line')).toContainText('Gone: six-pack')
    await expect(page.locator('#s-streak')).toHaveText('0')
    await page.locator('#show').fill('0')
    await expect(page.locator('#miss')).toBeDisabled()
    await expect(page.locator('#s-rank')).toHaveText('Unranked')
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('home page on a phone: a thumb can hold, drift and share the screen, and nothing falls off it', async () => {
  const { page, errors, close } = await open('/')
  try {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    const size = async (width: number, height: number): Promise<void> => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true })
      await page.waitForTimeout(200)
    }
    const inside = (id: string): Promise<boolean> => page.evaluate((i) => {
      const r = document.getElementById(i)!.getBoundingClientRect()
      return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
    }, id)
    // An iPhone SE with Safari's bars, a tall phone, a phone on its side, an iPad.
    for (const [w, h] of [[375, 553], [412, 839], [844, 340], [768, 1024], [320, 568]] as const) {
      await size(w, h)
      expect(await inside('hold'), `${w}x${h}`).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}x${h}`).toBe(true)
    }

    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: Array<[number, number, number]>): Promise<unknown> =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) })
    const b = (await page.locator('#hold').boundingBox())!
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
    for (let i = 1; i <= 3; i++) {
      await touch('touchStart', [x, y, 0])
      await page.waitForTimeout(300)
      // The thumb slides off the button, and another finger taps the page.
      await touch('touchMove', [x + 20, y - 150, 0])
      await touch('touchStart', [x + 20, y - 150, 0], [60, 200, 1])
      await touch('touchEnd', [60, 200, 1])
      await page.waitForTimeout(600)
      await expect(page.locator('#hero')).toHaveClass(/down/)
      await touch('touchEnd')
      await expect(page.locator('#hero-n')).toHaveText(String(i))
      await page.waitForTimeout(300)
    }
    expect(await page.evaluate(() => scrollY)).toBe(0)
    // READY makes room for all of itself, even on the smallest phone.
    await expect(page.locator('#ready-word')).toBeFocused()
    expect(await page.evaluate(() => {
      const at = (q: string): DOMRect => document.querySelector(q)!.getBoundingClientRect()
      return at('#ready-fighter').top >= at('#hero').top && at('#ready .small').bottom <= at('#hero').bottom
    })).toBe(true)

    // A swipe up the page that starts on a slider scrolls, and leaves the slider alone.
    await page.locator('#show').evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const s = (await page.locator('#show').boundingBox())!
    const before = await page.evaluate(() => scrollY)
    await touch('touchStart', [s.x + s.width * 0.8, s.y + 20, 0])
    for (let i = 1; i <= 8; i++) await touch('touchMove', [s.x + s.width * 0.8, s.y + 20 - i * 15, 0])
    await touch('touchEnd')
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 50)
    await expect(page.locator('#show')).toHaveValue('21')
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})

test('home page: every local link and picture exists', async () => {
  const { page, errors, close } = await open('/')
  try {
    const refs = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('a[href],img[src]')].map((e) => e.getAttribute('href') ?? e.getAttribute('src')!))
    for (const r of refs.filter((x) => x.startsWith('#') && x !== '#top')) expect(await page.locator(r).count(), r).toBe(1)
    for (const r of refs.filter((x) => !/^(https?:|#)/.test(x))) expect((await fetch(new URL(r, `${base}/`))).status, r).toBe(200)
    expect(refs).toContain('./try/')
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})
