import { expect, test } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toLobby } from './app'

test('a Ready Up user keeps their settings after upgrading to LevelUp, and the old folder is untouched', async () => {
  const appData = mkdtempSync(join(tmpdir(), 'levelup-appdata-'))
  const legacy = join(appData, 'Ready Up')

  // The old app: finish setup so the settings say "onboarded".
  const old = await launch({ userData: legacy })
  try {
    await toLobby(old.win)
  } finally {
    await old.app.close()
  }
  const before = readFileSync(join(legacy, 'settings.json'), 'utf8')
  expect(JSON.parse(before).onboarded).toBe(true)

  // LevelUp picks its own folder under appData and moves the data in on first run.
  const next = await launch({ env: { READYUP_USER_DATA: '', READYUP_APP_DATA: appData } })
  try {
    await next.win.locator('.onboarding, .lobby').first().waitFor()
    await expect(next.win.locator('.lobby')).toBeVisible()
    await expect(next.win.locator('.onboarding')).toHaveCount(0)
  } finally {
    await next.app.close()
  }
  const levelUp = join(appData, 'LevelUp')
  expect(JSON.parse(readFileSync(join(levelUp, 'settings.json'), 'utf8')).onboarded).toBe(true)
  expect(existsSync(join(levelUp, 'migrated-from-ready-up.json'))).toBe(true)
  expect(readFileSync(join(legacy, 'settings.json'), 'utf8')).toBe(before)
})
