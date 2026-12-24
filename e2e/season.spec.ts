import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blockedRequests, launch, mainEvents, toLobby, openSettings } from './app'

type Ctl = { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }

/** 300 camera-counted push-ups today, plus 500 self-reported ones that must not count. */
function seed(): string {
  const userData = join(mkdtempSync(join(tmpdir(), 'levelup-season-')), 'userData')
  mkdirSync(userData, { recursive: true })
  const at = Date.now() - 60_000
  const session = (id: string, cameraCounted: number, selfReported: number | null) => ({
    id, startedAt: at - 60_000, completedAt: at, status: 'ready',
    routine: { focusMinutes: 25, exerciseId: 'push_up', reps: 10, gameId: null }, task: '',
    focus: { measuredMs: 60_000, targetMs: 60_000, pauseCount: 0, endedEarly: false }, taskResult: null,
    move: { exerciseId: 'push_up', target: 10, cameraCounted, corrections: [], override: selfReported === null ? null : { at, reason: 'other', choice: 'self_report', selfReported }, completedAt: at },
    launches: [], matches: []
  })
  writeFileSync(join(userData, 'history.json'), JSON.stringify({ version: 1, sessions: [session('a', 300, null), session('b', 0, 500)] }))
  return userData
}

test('season track: type your rank in, gear goes on only where rank and reps both reach, and nothing leaves the PC', async () => {
  const userData = seed()
  const { app, win } = await launch({ userData })
  try {
    await toLobby(win)
    await win.evaluate(() => (window as unknown as Ctl).__readyup.controller.updateSettings({ motion: 'full' }))
    // The task field has focus on Home, so R would type: the button is the path here.
    await win.getByRole('button', { name: 'Rank', exact: true }).click()
    await expect(win.getByRole('heading', { name: /Gym rat to Grandmaster/i })).toBeVisible()
    await expect(win.getByTestId('track-line')).toContainText('Add your rank')
    await expect(win.getByTestId('worn-count')).toContainText('0')

    // Enter opens the form; Enter again saves.
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('rank-role')).toBeFocused()
    await win.getByTestId('rank-tier').selectOption('diamond')
    await win.getByTestId('rank-div-4').check()
    await win.getByTestId('rank-save').click()

    await expect(win.getByTestId('rank-chip-damage')).toContainText('Diamond 4')
    await expect(win.getByTestId('rank-chip-damage')).toContainText('you entered')
    // Rank reached Diamond, the gym lane reached Gold (300 camera-counted reps; the self-reported 500 add nothing).
    await expect(win.getByTestId('rung-gold')).toHaveAttribute('data-state', 'worn')
    await expect(win.getByTestId('rung-platinum')).toHaveAttribute('data-state', 'rank')
    await expect(win.getByTestId('worn-count')).toContainText('3')
    await expect(win.getByTestId('track-line')).toHaveText('Your rank says Diamond. Your body says Gold. 150 more push-ups to wear the platinum shoulder pads.')
    await expect(win.locator('.season-fighter .rg-kicks')).toHaveCount(1)
    await expect(win.locator('.season-fighter .rg-pads')).toHaveCount(0)
    await expect(win.getByTestId('rank-burst')).toBeVisible()

    // A promotion in the same tier gets the brief moment and a toast that says it in words.
    await win.keyboard.press('s')
    await win.getByTestId('rank-div-3').check()
    await win.keyboard.press('Enter')
    await expect(win.getByRole('status').filter({ hasText: 'Promoted: Diamond 3.' })).toBeVisible()

    await expect(win.getByTestId('rank-save')).toHaveCount(0)
    await win.keyboard.press('Escape')
    await expect(win.getByTestId('lobby-rank')).toContainText('Diamond 3')
    await expect(win.locator('.fighter-card .rg-chain')).toHaveCount(1)
    expect(await blockedRequests(app)).toEqual([])
    expect((await mainEvents(app)).filter((e) => e.type === 'rank.profile_check')).toEqual([])
  } finally {
    await app.close()
  }
  const file = JSON.parse(readFileSync(join(userData, 'rank.json'), 'utf8'))
  expect(file.readings.map((r: { tier: string; division: number; source: string }) => `${r.tier} ${r.division} ${r.source}`)).toEqual(['diamond 4 manual', 'diamond 3 manual'])
})

test('season track: reads the public profile only once switched on, and says where the rank came from', async () => {
  const hits: string[] = []
  const icon = 'https://static.playoverwatch.com/images/pages/career/icons'
  const page = `<div class="mouseKeyboard-view Profile-playerSummary--rankWrapper is-active"><div class="Profile-playerSummary--roleWrapper"><div class="Profile-playerSummary--role"><img src="${icon}/role/support.1.svg#icon"></div>` +
    `<img class="Profile-playerSummary--rank" src="${icon}/rank/Rank_PlatinumTier.2.png"><img class="Profile-playerSummary--rank" src="${icon}/rank/TierDivision_2.3.png"></div></div>` +
    '<blz-section class="stats competitive-view" data-latestherostatrankseasonow2="21"></blz-section>'
  const server: Server = createServer((req, res) => {
    hits.push(req.url ?? '')
    if (req.url === '/en-us/career/Cvee-1234/') { res.writeHead(302, { Location: '/en-us/career/abc/' }); return res.end() }
    if (req.url === '/en-us/career/abc/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(page) }
    res.writeHead(404); res.end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const { app, win } = await launch({ userData: seed(), env: { READYUP_E2E_OW_PROFILE_BASE: base } })
  try {
    await toLobby(win)
    await openSettings(win, 'Games')
    await win.getByTestId('rank-battletag').fill('Cvee 1234')
    await win.getByTestId('rank-battletag').press('Enter')
    await expect(win.getByRole('alert')).toContainText("doesn't look like a BattleTag")
    await win.getByTestId('rank-battletag').fill('Cvee#1234')
    await win.getByTestId('rank-battletag').press('Enter')
    await expect(win.getByTestId('rank-profile')).toBeEnabled()
    await win.waitForTimeout(400)
    expect(hits).toEqual([]) // a BattleTag alone sends nothing
    await win.getByTestId('rank-profile').check()
    await win.getByRole('button', { name: 'Open the season track' }).click()
    await expect(win.getByTestId('rank-chip-support')).toContainText('Platinum 2')
    await expect(win.getByTestId('rank-chip-support')).toContainText('from your profile')
    await expect(win.getByTestId('profile-status')).toContainText("Read from Cvee#1234's public profile")
    await expect(win.getByRole('heading', { name: /Gym rat/i })).toBeVisible()
    await expect(win.getByText('season 21')).toBeVisible()
    await expect(win.getByTestId('season-primary')).toContainText('Check my rank')
    expect(hits).toEqual(['/en-us/career/Cvee-1234/', '/en-us/career/abc/'])
    const checks = (await mainEvents(app)).filter((e) => e.type === 'rank.profile_check')
    expect(checks.map((e) => e.data.outcome)).toEqual(['ok'])
  } finally {
    await app.close()
    server.close()
  }
})
