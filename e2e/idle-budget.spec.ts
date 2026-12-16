import { expect, test } from '@playwright/test'
import { launch, toLobby } from './app'

// Featherweight when idle (docs/TASTE.md): sitting on the Lobby, LevelUp barely uses the CPU, keeps the
// renderer small, and doesn't load the pose model until a ready check starts.
test('idle on the Lobby stays inside the budget', async () => {
  const { app, win } = await launch()
  try {
    await toLobby(win)
    await win.waitForTimeout(6000)
    const samples: Array<{ cpu: number; tabMb: number }> = []
    for (let i = 0; i < 3; i++) {
      await win.waitForTimeout(2000)
      samples.push(await app.evaluate(({ app }) => {
        const m = app.getAppMetrics()
        return {
          cpu: m.reduce((sum, p) => sum + p.cpu.percentCPUUsage, 0),
          tabMb: Math.max(...m.filter((p) => p.type === 'Tab').map((p) => p.memory.workingSetSize)) / 1024
        }
      }))
    }
    const cpu = samples.reduce((s, x) => s + x.cpu, 0) / samples.length
    const tabMb = Math.max(...samples.map((s) => s.tabMb))
    console.log(`idle: ${cpu.toFixed(2)}% CPU across processes, renderer ${tabMb.toFixed(0)} MB`)
    expect(cpu).toBeLessThan(5)
    expect(tabMb).toBeLessThan(220)
    const model = await win.evaluate(() => (window as unknown as { __readyup: { engine: { pose: { status: { status: string } } } } }).__readyup.engine.pose.status.status)
    expect(model).toBe('idle')
  } finally {
    await app.close()
  }
})
