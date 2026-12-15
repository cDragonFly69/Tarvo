import { chromium } from 'playwright-core'
import { ensureFixtureServer } from './fixture-server-client.mjs'

const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await context.newPage()
const pageErrors = []
page.on('pageerror', (error) => pageErrors.push(error.message))
await page.goto(`${url}/fixtures.html?worker=1`)
await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
  timeout: 60000
})

const cases = [
  [300, 'panel300'],
  [340, 'panel340'],
  [420, 'panel420'],
  [520, 'panel520'],
  [560, 'panel560']
]
const results = []
for (const [width, fixture] of cases) {
  for (const theme of ['dark', 'light']) {
    pageErrors.length = 0
    await page.evaluate(
      ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
      [`code-mode/CodeConversationPanel:${fixture}`, theme]
    )
    await page.waitForFunction(
      () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState ?? ''),
      undefined,
      { timeout: 60000 }
    )
    const outcome = await page.evaluate(() => {
      const root = document.documentElement
      if (root.dataset.fixtureState === 'error') {
        return { error: root.dataset.fixtureError ?? 'fixture error' }
      }
      const frame = document.getElementById('component-fixture-frame')
      const panel = frame.querySelector('[data-code-conversations]')
      const panelHeader = panel.querySelector('[data-code-conversations-header]')
      const paneHeader = panel.querySelector('.pane-title-bar')
      const actions = panel.querySelector('.pane-title-actions')
      const banner = panel.querySelector('[data-bot-home-banner]')
      const bannerTrigger = panel.querySelector('[data-bot-home-banner-trigger]')
      const inlineBar = panel.querySelector('[data-bot-inline-dispatches]')
      const list = panel.querySelector('[data-bot-inline-dispatches-list]')
      const transcript = panel.querySelector('[data-fixture-transcript]')
      const rows = [...panel.querySelectorAll('[data-bot-inline-dispatch-row]')]
      const rect = (element) => {
        const r = element.getBoundingClientRect()
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height
        }
      }
      const overlap = (a, b) =>
        a.left < b.right - 0.5 &&
        b.left < a.right - 0.5 &&
        a.top < b.bottom - 0.5 &&
        b.top < a.bottom - 0.5
      const panelHeaderRect = rect(panelHeader)
      const paneHeaderRect = rect(paneHeader)
      const headerRect = paneHeaderRect
      const bannerRect = rect(banner)
      const bannerTriggerRect = rect(bannerTrigger)
      const actionsRect = rect(actions)
      const actionButtons = [...actions.querySelectorAll('button')].map(rect)
      const failures = []
      if (Math.round(panelHeaderRect.height) !== 32) {
        failures.push(`panel header height ${panelHeaderRect.height}`)
      }
      if (Math.round(paneHeaderRect.height) !== 40) {
        failures.push(`pane header height ${paneHeaderRect.height}`)
      }
      if (overlap(bannerRect, actionsRect) || overlap(bannerTriggerRect, actionsRect)) {
        failures.push('banner overlaps actions')
      }
      for (let i = 0; i < actionButtons.length; i += 1) {
        for (let j = i + 1; j < actionButtons.length; j += 1) {
          if (overlap(actionButtons[i], actionButtons[j])) {
            failures.push(`action buttons ${i}/${j} overlap`)
          }
        }
      }
      for (const [name, r] of [
        ['banner', bannerRect],
        ['actions', actionsRect]
      ]) {
        if (r.left < headerRect.left - 0.5 || r.right > headerRect.right + 0.5) {
          failures.push(`${name} horizontal escape`)
        }
        if (r.top < headerRect.top - 0.5 || r.bottom > headerRect.bottom + 0.5) {
          failures.push(`${name} vertical escape`)
        }
      }
      for (const [name, element] of [
        ['panel', panel],
        ['panelHeader', panelHeader],
        ['paneHeader', paneHeader],
        ['inlineBar', inlineBar],
        ['list', list],
        ['rowList', list]
      ]) {
        if (element.scrollWidth > element.clientWidth + 1) {
          failures.push(`${name} horizontal overflow`)
        }
      }
      const firstRow = rows[0]
      const firstTitle =
        firstRow?.querySelector('[data-bot-inline-dispatch-title]')?.textContent?.trim() ?? ''
      const firstIdentity =
        firstRow?.querySelector('[data-worker-identity-text]')?.textContent?.trim() ?? ''
      if (firstTitle.includes('You are working inside Tavro')) {
        failures.push('raw preamble leaked')
      }
      if (!firstIdentity.includes('·')) {
        failures.push('missing identity micro-label')
      }
      if (rows.some((row) => row.textContent?.includes('查看子会话'))) {
        failures.push('view-subsession text rendered')
      }
      if (panel.querySelectorAll('[data-bot-dispatch-project-badge]').length !== 0) {
        failures.push('uniform project badge repeated')
      }
      if (!list || list.scrollHeight <= list.clientHeight) {
        failures.push('expanded list not capped')
      }
      if (!transcript || transcript.clientHeight < 160) {
        failures.push('transcript space too small')
      }
      const summaryRect = firstRow?.querySelector('[data-worker-identity-text]')?.parentElement
        ? (() => {
            const parent =
              firstRow.querySelector('[data-worker-identity-text]').closest('span.flex') ?? firstRow
            const spans = [...parent.children]
            return spans.length >= 2 ? rect(spans[0]) : null
          })()
        : null
      const identityRect = firstRow?.querySelector('[data-worker-identity]')
        ? rect(firstRow.querySelector('[data-worker-identity]'))
        : null
      if (summaryRect && identityRect && overlap(summaryRect, identityRect)) {
        failures.push('summary overlaps identity')
      }
      return {
        ok: failures.length === 0,
        failures,
        measurements: JSON.parse(frame.dataset.fixtureMeasurement ?? '{}'),
        headerHeight: Math.round(panelHeaderRect.height),
        tabStripHeight: Math.round(
          panel.querySelector('[data-tab-group-strip-id]').getBoundingClientRect().height
        ),
        paneHeaderHeight: Math.round(paneHeaderRect.height),
        actionButtonCount: actionButtons.length,
        rowCount: rows.length,
        firstTitle,
        firstIdentity,
        listClientHeight: Math.round(list?.clientHeight ?? 0),
        listScrollHeight: Math.round(list?.scrollHeight ?? 0),
        transcriptHeight: Math.round(transcript?.clientHeight ?? 0),
        panelScrollWidth: panel.scrollWidth,
        panelClientWidth: panel.clientWidth
      }
    })
    results.push({ panelWidth: width, theme, ...outcome, pageErrors: [...pageErrors] })
  }
}
await browser.close()
console.log(JSON.stringify(results, null, 2))
if (results.some((result) => !result.ok || (result.pageErrors?.length ?? 0) > 0)) {
  process.exitCode = 1
}
