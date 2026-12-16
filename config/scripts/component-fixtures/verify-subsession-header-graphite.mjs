import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = path.resolve(
  process.argv.find((arg) => arg.startsWith('--out='))?.slice('--out='.length) ??
    'docs/reports/assets/2026-12-16-subsession-header-graphite'
)
const fixtures = [
  'wideClosing',
  'narrow560Closing',
  'narrow480Closing',
  'wideRunning',
  'wideKept',
  'narrow480Running',
  'narrow480Kept'
]

const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const measurements = []
const contrasts = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
    timeout: 60_000
  })
  for (const theme of ['light', 'dark']) {
    for (const name of fixtures) {
      await page.evaluate(
        ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
        [`bots/dispatches/BotSubsessionHeader:${name}`, theme]
      )
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState ?? ''),
        undefined,
        { timeout: 60_000 }
      )
      const result = await page.evaluate(() => {
        const root = document.documentElement
        const error = root.dataset.fixtureState === 'error' ? root.dataset.fixtureError : null
        const frame = document.querySelector('#component-fixture-frame')
        return { error, measurement: JSON.parse(frame?.dataset.fixtureMeasurement ?? 'null') }
      })
      assert.equal(result.error, null, `${name}.${theme}: fixture error`)
      assert.ok(result.measurement, `${name}.${theme}: missing measurement`)
      measurements.push({ fixture: name, theme, ...result.measurement })
      for (const [target, contrast] of Object.entries(result.measurement.contrast)) {
        if (contrast === null) {
          continue
        }
        assert.ok(contrast >= 4.5, `${name}.${theme} ${target} contrast ${contrast} < 4.5`)
        contrasts.push({
          fixture: name,
          theme,
          state: result.measurement.state,
          target,
          contrast
        })
      }
    }
  }
  await mkdir(outDir, { recursive: true })
  await writeFile(
    path.join(outDir, 'layout-measurements.json'),
    `${JSON.stringify(measurements, null, 2)}\n`
  )
  await writeFile(
    path.join(outDir, 'contrast-check.json'),
    `${JSON.stringify(
      {
        method:
          'Playwright headless Chrome computed styles (solid palette tokens); WCAG relative-luminance contrast, every text pair requires >= 4.5:1.',
        results: contrasts
      },
      null,
      2
    )}\n`
  )
  console.log(
    `${fixtures.length * 2} fixture renders passed; ${contrasts.length} contrast pairs >= 4.5:1`
  )
} finally {
  await browser.close()
  await stopFixtureServer()
}
