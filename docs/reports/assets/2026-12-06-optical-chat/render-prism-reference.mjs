import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright-core'

const upstream = resolve(process.argv[2])
const output = join(import.meta.dirname, 'prism-reference')
await mkdir(output, { recursive: true })
const commit = execFileSync('git', ['-C', upstream, 'rev-parse', 'HEAD'], {
  encoding: 'utf8'
}).trim()
const metadata = JSON.parse(await readFile(join(upstream, 'package.json'), 'utf8'))
const record = {
  commit,
  version: metadata.version,
  license: metadata.license,
  viewport: { width: 600, height: 300 },
  samples: [],
  passed: false
}
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: record.viewport, deviceScaleFactor: 2 })
  for (const theme of ['dark', 'light']) {
    await page.setContent(
      `<html data-ag-cs-theme="${theme}"><body style="margin:0;display:flex;gap:24px;padding:32px;background:${theme === 'dark' ? '#101218' : '#f2f5fa'}"><canvas></canvas><canvas></canvas><canvas></canvas></body></html>`
    )
    await page.addScriptTag({ path: join(upstream, 'vendor/pulse-dashboard/capsule-skin.js') })
    await page.addScriptTag({ path: join(upstream, 'vial-core.js') })
    const states = await page.evaluate((theme) => {
      const fills = [0.06, 0.46, 0.94]
      window.referenceVials = [...document.querySelectorAll('canvas')].map((canvas, i) => {
        canvas.style.width = '96px'
        canvas.style.height = '220px'
        const vial = window.__agVialCore.mountPhysicalWaterVial(canvas, {
          fill: fills[i],
          isDark: theme === 'dark',
          streaming: false,
          reduceMotion: true
        })
        vial.setLevel(fills[i])
        for (let frame = 0; frame < 240; frame++) {
          vial.step(1 / 120)
        }
        return vial
      })
      return window.referenceVials.map((v) => v.getDebugState())
    }, theme)
    assert.equal(states.length, 3)
    await page.screenshot({ path: join(output, `original-vials-${theme}.png`) })
    record.samples.push({ theme, states })
    await page.evaluate(() => window.referenceVials.forEach((v) => v.dispose()))
  }
  record.passed = true
} finally {
  await browser.close()
  record.browserClosed = true
  await writeFile(join(output, 'reference.json'), `${JSON.stringify(record, null, 2)}\n`)
}
console.log(JSON.stringify(record))
