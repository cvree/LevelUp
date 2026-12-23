import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'

// The public site as it deploys: the landing page and the Rep Lab at /try/, served from dist/site.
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

test('landing page: every local link and picture exists', async () => {
  const { page, errors, close } = await open('/')
  try {
    const refs = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('a[href],img[src]')].map((e) => e.getAttribute('href') ?? e.getAttribute('src')!))
    for (const r of refs.filter((x) => x.startsWith('#') && x !== '#top')) expect(await page.locator(r).count(), r).toBe(1)
    for (const r of refs.filter((x) => !/^(https?:|#)/.test(x))) expect((await fetch(new URL(r, `${base}/`))).status, r).toBe(200)
    expect(refs).toContain('try/')
    expect(errors).toEqual([])
  } finally {
    await close()
  }
})
