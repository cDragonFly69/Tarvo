import { expect, test } from '@playwright/test'

// RUST-03 2.6: a renderer-boundary check. The fixture supplies synthetic preload
// responses; its request→DOM measurement is not a worker/IPC or full-app benchmark.
test('usage log keeps only the failed provider’s old rows and recovers on refresh', async ({
  page
}, testInfo) => {
  await page.goto('/fixtures.html?id=stats%2FUsageLogPane%3Amixed')
  const panel = page.locator('#component-fixture-frame section[aria-label]')
  const row = (session: string) => panel.getByRole('cell', { name: session, exact: true })
  await expect(row('synthetic-agy-session')).toBeVisible()
  await expect(row('synthetic-codex-session')).toBeVisible()

  // Arm each scenario in the click capture phase. A background poll before the
  // click must not consume the failure or turn the case into a placebo.
  await panel.evaluate((root) => {
    const button = root.querySelector('button')
    if (!button) {
      throw new Error('Missing usage-log refresh control')
    }
    let round = 0
    button.addEventListener(
      'click',
      () => {
        round++
      },
      { capture: true }
    )
    const codex = window.api.codexUsage
    const agy = window.api.antigravityUsage
    const readCodex = codex.getUsageLog.bind(codex)
    const readAgy = agy.getUsageLog.bind(agy)
    const requireQuery = (query: Parameters<typeof readCodex>[0]) => {
      if (query.scope !== 'all' || query.limit !== 200) {
        throw new Error('Unexpected scope or row limit')
      }
    }
    codex.getUsageLog = async (query) => {
      requireQuery(query)
      const rows = await readCodex(query)
      return round ? rows.map((entry) => ({ ...entry, sessionId: 'updated-codex' })) : rows
    }
    agy.getUsageLog = async (query) => {
      requireQuery(query)
      if (round === 1) {
        throw new Error('Synthetic transient scan failure')
      }
      if (round !== 2) {
        return readAgy(query)
      }
      if (!performance.getEntriesByName('usage-log:recovery-request').length) {
        performance.mark('usage-log:recovery-request')
      }
      return (await readAgy(query)).map((entry) => ({ ...entry, sessionId: 'recovered-agy' }))
    }
    const observer = new MutationObserver(() => {
      if (!root.querySelector('td[title="recovered-agy"]')) {
        return
      }
      observer.disconnect()
      performance.measure('usage-log:recovery-request-to-dom', 'usage-log:recovery-request')
    })
    observer.observe(root, {
      subtree: true,
      characterData: true,
      childList: true,
      attributes: true
    })
  })

  const refresh = panel.getByRole('button')
  await refresh.click()
  await expect(panel.getByRole('alert')).toContainText('Antigravity')
  await expect(row('synthetic-agy-session')).toBeVisible()
  await expect(row('updated-codex')).toBeVisible()
  await expect(row('synthetic-codex-session')).toHaveCount(0)

  await refresh.click()
  await expect(row('recovered-agy')).toBeVisible()
  await expect(row('updated-codex')).toBeVisible()
  await expect(row('synthetic-agy-session')).toHaveCount(0)
  await expect(panel.getByRole('alert')).toHaveCount(0)
  const durationsMs = await page.evaluate(() =>
    performance
      .getEntriesByName('usage-log:recovery-request-to-dom', 'measure')
      .map((e) => e.duration)
  )
  expect(durationsMs).toHaveLength(1)
  await testInfo.attach('renderer-recovery-timing', {
    contentType: 'application/json',
    body: JSON.stringify({
      boundary: 'synthetic preload request to committed DOM row',
      durationsMs
    })
  })
})
