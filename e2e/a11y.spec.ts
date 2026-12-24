import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { launch } from './app'

const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

/** Runs axe-core (WCAG 2.1 A/AA rules) on the current screen. Returns serious and critical issues. */
async function audit(win: Page, name: string): Promise<string[]> {
  // Contrast is measured at rest: a screen that is still fading in reads paler than it is. Loops never end, so skip them.
  await win.evaluate(async () => {
    const arriving = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    await Promise.race([Promise.allSettled(arriving.map((a) => a.finished)), new Promise((r) => setTimeout(r, 2000))])
  })
  await win.evaluate(AXE)
  const res = await win.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(ctx: Document, o: object): Promise<{ violations: Array<{ id: string; impact: string; nodes: Array<{ target: string[] }> }> }> } }).axe
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }))
  })
  return res.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${name}: ${v.id} (${v.impact}) at ${v.nodes.join(', ')}`)
}

test('every screen passes automated WCAG 2.1 AA checks (serious and critical)', async () => {
  const { app, win } = await launch({ env: { READYUP_E2E_TIME_SCALE: '3000' } })
  const issues: string[] = []
  try {
    await win.getByRole('button', { name: /Get started/ }).waitFor()
    for (const step of ['Hello', 'Your move', 'Your game', 'Set time', 'Out of sight', 'First set']) {
      await expect(win.locator('.onb-steps [aria-current="step"]')).toHaveText(step)
      issues.push(...(await audit(win, `onboarding: ${step}`)))
      if (step !== 'First set') await win.keyboard.press('Enter')
    }
    await win.getByRole('button', { name: 'Skip setup' }).click()
    await win.locator('.lobby').waitFor()
    issues.push(...(await audit(win, 'lobby')))
    await win.keyboard.press('Enter')
    await win.locator('.timer').waitFor()
    issues.push(...(await audit(win, 'focus')))
    await win.locator('.review .question').waitFor({ timeout: 20_000 })
    issues.push(...(await audit(win, 'review')))
    await win.keyboard.press('1')
    await win.getByText("Let's set up your camera").waitFor()
    issues.push(...(await audit(win, 'camera setup')))
    await win.getByRole('button', { name: 'Continue anyway' }).click()
    await win.getByTestId('move-total').waitFor()
    issues.push(...(await audit(win, 'move')))
    await win.keyboard.press('s')
    await win.getByRole('heading', { name: 'Skip this set?' }).waitFor()
    issues.push(...(await audit(win, 'skip dialog')))
    await win.getByRole('button', { name: 'Skip set' }).click()
    await win.locator('.readyword').waitFor()
    await win.waitForTimeout(1500) // let the lock-in finish so contrast is measured at rest
    issues.push(...(await audit(win, 'ready')))
    await win.getByRole('button', { name: 'History', exact: true }).click()
    await win.locator('.history').waitFor()
    issues.push(...(await audit(win, 'history')))
    await win.getByRole('button', { name: 'Settings', exact: true }).click()
    await win.locator('.settings').waitFor()
    for (const tab of ['Routine', 'Games', 'Alarms', 'Camera and phone', 'Streaming', 'App and data']) {
      await win.getByRole('tab', { name: tab }).click()
      issues.push(...(await audit(win, `settings: ${tab}`)))
    }
    await win.getByRole('button', { name: 'Rank', exact: true }).click()
    await win.getByTestId('gym-panel').waitFor()
    issues.push(...(await audit(win, 'rank')))
    await win.keyboard.press('Control+Shift+D')
    await win.getByRole('heading', { name: 'Diagnostics' }).waitFor()
    issues.push(...(await audit(win, 'diagnostics')))
  } finally {
    await app.close()
  }
  expect(issues).toEqual([])
})
