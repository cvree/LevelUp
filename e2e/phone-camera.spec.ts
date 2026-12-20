import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { request } from 'node:https'
import { launch, toLobby } from './app'

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer()
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port
      s.close(() => resolve(port))
    })
  })
}

/** GET over HTTPS that accepts LevelUp's self-made certificate, like a phone after the one-time warning. */
function get(url: string): Promise<{ status: number; body: string; cert: string | null }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { rejectUnauthorized: false, agent: false }, (res) => {
      const peer = (res.socket as unknown as { getPeerCertificate(): { subject?: { CN?: string } } }).getPeerCertificate()
      let body = ''
      res.on('data', (c: Buffer) => { body += c.toString() })
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, body, cert: peer?.subject?.CN ?? null })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

test('a phone scans the QR code, streams its camera over Wi-Fi, and LevelUp switches to it and back', async () => {
  test.setTimeout(120_000)
  const port = await freePort()
  const { app, win } = await launch({ env: { READYUP_E2E_PHONE_CAMERA_PORT: String(port), READYUP_E2E_PHONE_HOST: '127.0.0.1' } })
  let phone: ElectronApplication | null = null
  try {
    await toLobby(win)
    // Off until asked for: nothing listens.
    await expect(get(`https://127.0.0.1:${port}/`)).rejects.toThrow()

    await win.getByRole('button', { name: 'Settings' }).click()
    await win.getByRole('button', { name: 'Open camera setup' }).click()
    await expect(win.locator('.setup')).toBeVisible()
    await win.getByRole('button', { name: 'Use your phone as a camera' }).click()
    await win.getByRole('button', { name: 'Show the QR code' }).click()
    await expect(win.getByTestId('phone-camera-qr')).toBeVisible()
    await expect(win.getByText(/Waiting for your phone/)).toBeVisible()

    const st = await win.evaluate(() => window.readyup.phoneCameraStatus())
    const url = st.url!
    expect(url).toMatch(new RegExp(`^https://127\\.0\\.0\\.1:${port}/p/[A-Za-z0-9_-]{32}/$`))
    const page = await get(url)
    expect(page.status).toBe(200)
    expect(page.cert).toBe('LevelUp on this PC')
    // Wrong or missing pairing code: nothing to see.
    expect((await get(`https://127.0.0.1:${port}/p/${'x'.repeat(32)}/`)).status).toBe(404)

    // The "phone": a separate browser with its own fake camera, that knows nothing but the QR link.
    phone = await electron.launch({
      args: [join(process.cwd(), 'e2e/fixtures/fake-phone.mjs')],
      env: { ...process.env, FAKE_PHONE_URL: url, FAKE_PHONE_DATA: mkdtempSync(join(tmpdir(), 'fake-phone-')) } as Record<string, string>
    })
    const p = await phone.firstWindow()
    await p.waitForLoadState('domcontentloaded')
    await p.getByRole('button', { name: 'Start camera' }).click()
    await expect(p.locator('#linkText')).toHaveText('LIVE ON PC', { timeout: 20_000 })

    await expect(win.getByTestId('phone-camera-live')).toBeVisible({ timeout: 20_000 })
    await win.getByRole('button', { name: 'Done' }).click()
    const select = win.locator('.setup select')
    await expect(select).toHaveValue('levelup-phone-camera', { timeout: 15_000 })
    await expect(select.locator('option:checked')).toHaveText('Phone camera (Wi-Fi)')
    const cam = (): Promise<{ status: string; width: number | null }> => win.evaluate(() => (window as unknown as { __readyup: { engineStore: { getState(): { camera: { status: string; width: number | null } } } } }).__readyup.engineStore.getState().camera)
    await expect.poll(cam).toMatchObject({ status: 'live' })
    expect((await cam()).width).toBeGreaterThan(0)
    // Frames keep coming: a camera that stops sending pictures turns "stalled" after 2 s.
    await win.waitForTimeout(3000)
    expect((await cam()).status).toBe('live')

    // Rotation lock on: "Turn picture" turns what the PC gets, and LevelUp follows the new shape (portrait).
    const shape = async (): Promise<string> => { const c = await win.evaluate(() => (window as unknown as { __readyup: { engineStore: { getState(): { camera: { width: number | null; height: number | null } } } } }).__readyup.engineStore.getState().camera); return (c.height ?? 0) > (c.width ?? 0) ? 'tall' : 'wide' }
    expect(await shape()).toBe('wide')
    await p.getByRole('button', { name: 'Turn picture 90 degrees' }).click()
    await expect.poll(shape, { timeout: 15_000 }).toBe('tall')
    await expect(p.locator('#tip')).toContainText('The picture is tall')
    await p.getByRole('button', { name: 'Turn picture 90 degrees' }).click()
    await expect.poll(shape, { timeout: 15_000 }).toBe('wide')
    expect((await cam()).status).toBe('live')

    // The phone stops: LevelUp goes back to the webcam by itself.
    await p.getByRole('button', { name: 'Stop' }).click()
    await expect(select).not.toHaveValue('levelup-phone-camera', { timeout: 15_000 })
    await expect.poll(async () => (await cam()).status).toBe('live')

    // Switching it off closes the page.
    await win.getByRole('button', { name: 'Use your phone as a camera' }).click()
    await win.getByRole('button', { name: 'Turn off phone camera' }).click()
    await expect.poll(() => get(`https://127.0.0.1:${port}/`).then(() => 'up', () => 'down')).toBe('down')
  } finally {
    await phone?.close()
    await app.close()
  }
})
