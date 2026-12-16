import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-16-fix-model-picker-single-line-rows'
const fixtureId = 'native-chat/session/options/controls/NativeChatModelReference:singleLineRows'
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const results = []
const round = (value) => Math.round(value * 100) / 100

try {
  await mkdir(outDir, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 360, height: 620 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const theme of ['light', 'dark']) {
    await page.evaluate(
      ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
      [fixtureId, theme]
    )
    await page.waitForFunction(
      () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState ?? ''),
      undefined,
      { timeout: 60000 }
    )
    const failure = await page.evaluate(() => document.documentElement.dataset.fixtureError)
    assert.equal(failure, undefined, `${fixtureId} [${theme}] render failed: ${failure}`)
    const metrics = await page.evaluate(() => {
      const round = (value) => Math.round(value * 100) / 100
      const box = (element) => {
        if (!element) {
          return null
        }
        const rect = element.getBoundingClientRect()
        return {
          x: round(rect.x),
          y: round(rect.y),
          width: round(rect.width),
          height: round(rect.height),
          right: round(rect.right),
          bottom: round(rect.bottom)
        }
      }
      const options = [...document.querySelectorAll('[role="option"]')]
      const rows = options.map((option) => {
        const label = option.querySelector('[title]')
        const trailing = label?.nextElementSibling ?? null
        const style = label ? getComputedStyle(label) : null
        return {
          text: option.textContent?.trim() ?? '',
          height: round(option.getBoundingClientRect().height),
          box: box(option),
          label: label?.textContent ?? '',
          title: label?.getAttribute('title') ?? null,
          labelBox: box(label),
          labelTruncated: label ? label.scrollWidth > label.clientWidth + 1 : false,
          labelStyle: style
            ? {
                whiteSpace: style.whiteSpace,
                overflow: style.overflow,
                textOverflow: style.textOverflow,
                overflowWrap: style.overflowWrap,
                wordBreak: style.wordBreak
              }
            : null,
          trailingBox: box(trailing),
          trailingRight: trailing ? round(trailing.getBoundingClientRect().right) : null
        }
      })
      return {
        dataModelIdCount: document.querySelectorAll('[data-model-id]').length,
        options: rows
      }
    })
    assert.equal(metrics.dataModelIdCount, 0, 'raw model ID subtitle must not render')
    assert.ok(metrics.options.length >= 4, 'expected four model rows')
    const heights = metrics.options.map((row) => row.height)
    const spread = Math.max(...heights) - Math.min(...heights)
    assert.ok(spread <= 1, `row heights differ by ${spread}px: ${heights.join(', ')}`)
    const terra = metrics.options.find((row) => row.label === 'GPT-5.6 Terra')
    const sol = metrics.options.find((row) => row.label === 'gpt-5.6-sol')
    const longRow = metrics.options.find((row) => row.label.includes('Long Model Name'))
    assert.ok(terra && sol && longRow, 'fixture models missing')
    assert.equal(terra.title, 'gpt-5.6-terra')
    assert.equal(sol.title, 'gpt-5.6-sol')
    assert.equal(longRow.title, 'gpt-5.5-codex-preview-long-model-id')
    assert.ok(!terra.text.includes('gpt-5.6-terra'), 'raw ID must not be visible text')
    assert.ok(!longRow.text.includes('gpt-5.5-codex-preview-long-model-id'))
    assert.ok(longRow.labelTruncated, 'long model name must truncate in narrow width')
    for (const row of metrics.options) {
      assert.ok(row.labelBox.height <= 24, `label wrapped to ${row.labelBox.height}px`)
      assert.equal(row.labelStyle.whiteSpace, 'nowrap')
      assert.equal(row.labelStyle.textOverflow, 'ellipsis')
      assert.equal(row.labelStyle.overflow, 'hidden')
      assert.ok(row.trailingRight <= row.box.right + 0.5, 'capabilities overflow row')
      assert.ok(row.labelBox.right <= row.trailingBox.x + 0.5, `${row.label} overlaps capabilities`)
    }
    const input = page.locator('[data-model-picker-search] input')
    await input.fill('gpt-5.6-terra')
    await page.waitForFunction(() => {
      const visible = [...document.querySelectorAll('[role="option"]')].filter(
        (option) => !option.hidden
      )
      return visible.length === 1 && visible[0]?.textContent?.includes('GPT-5.6 Terra')
    })
    await input.fill('')
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[role="option"]')].filter((option) => !option.hidden)
          .length >= 4
    )
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${outDir}/singleLineRows-narrow-${theme}.png` })
    results.push({ theme, ...metrics, heightSpread: round(spread) })
  }
} finally {
  await browser.close()
}

await writeFile(
  `${outDir}/geometry-check.json`,
  `${JSON.stringify({ generatedAt: new Date().toISOString(), fixtureId, results }, null, 2)}\n`
)
console.log(JSON.stringify({ fixtureId, themes: results.map((r) => r.theme), checked: true }))
