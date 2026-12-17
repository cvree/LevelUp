import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toLobby } from './app'

/** Skips the set with an override, the quickest way through Move in a test. */
async function finishWithOverride(win: import('@playwright/test').Page): Promise<void> {
  await expect(win.getByTestId('move-total')).toBeVisible({ timeout: 20_000 })
  await win.keyboard.press('o')
  await win.getByLabel('Injury').check()
  await win.getByRole('button', { name: 'Use override' }).click()
}

test('work loop: with no game open the alarm takes over Home, Enter starts a set, and finishing it goes back', async () => {
  const { app, win, userData } = await launch({ env: { READYUP_E2E_WORK_MS: '2500' } })
  try {
    await toLobby(win)
    await win.evaluate(() => (window as unknown as { __readyup: { controller: { updateSettings(p: object): Promise<unknown> } } }).__readyup.controller.updateSettings({ lastSetupOkAt: Date.now() }))
    await expect(win.getByTestId('coach-line')).toContainText('Work loop')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 10_000 })
    await expect(win.getByTestId('alarm-start')).toBeFocused()
    // Snooze is small and limited.
    await expect(win.getByTestId('alarm-snooze')).toContainText('2 left')
    await win.keyboard.press('Enter')
    await finishWithOverride(win)
    await expect(win.getByText('Set logged as an override. Back to it.')).toBeVisible()
    await expect(win.locator('.lobby')).toBeVisible()
  } finally {
    await app.close()
  }
  const history = JSON.parse(readFileSync(join(userData, 'history.json'), 'utf8'))
  expect(history.sessions[0].task).toBe('Work-loop set')
  expect(history.sessions[0].focus.measuredMs).toBe(0)
})

test('VALORANT: never rings mid-match, rings when the match ends, and Home says what it is waiting for', async () => {
  const d = mkdtempSync(join(tmpdir(), 'readyup-coach-'))
  const procs = join(d, 'processes.txt')
  const phase = join(d, 'phase.txt')
  writeFileSync(procs, 'explorer.exe\n')
  writeFileSync(phase, '')
  const { app, win } = await launch({ env: { READYUP_E2E_PROCESSES: procs, READYUP_E2E_MATCH_PHASE: phase } })
  try {
    await toLobby(win)
    writeFileSync(procs, 'explorer.exe\nVALORANT-Win64-Shipping.exe\n')
    writeFileSync(phase, 'ingame\n')
    await expect(win.getByTestId('coach-line')).toContainText('Playing VALORANT · in a match · set after this game')
    await win.waitForTimeout(800)
    await expect(win.locator('.alarm')).toHaveCount(0)
    writeFileSync(phase, 'menus\n')
    await expect(win.getByRole('heading', { name: /SET TIME/ })).toBeVisible({ timeout: 5000 })
    await expect(win.getByText('Game over. Get up.')).toBeVisible()
    // Queued straight into the next match: the alarm stops until that one ends.
    writeFileSync(phase, 'ingame\n')
    await expect(win.locator('.lobby')).toBeVisible({ timeout: 5000 })
  } finally {
    await app.close()
  }
})

test('the alarm never interrupts a focus block', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_WORK_MS: '3000' } })
  try {
    await toLobby(win)
    await win.keyboard.press('Enter')
    await expect(win.locator('.focus')).toBeVisible()
    await win.waitForTimeout(4000)
    await expect(win.locator('.alarm')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
