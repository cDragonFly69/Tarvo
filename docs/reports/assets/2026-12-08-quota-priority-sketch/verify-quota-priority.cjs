const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const requireProject = createRequire('/Users/dragonfly/codeproject/Tavro/package.json')
const { chromium } = requireProject('playwright-core')
const React = requireProject('react')
const ReactDOMServer = requireProject('react-dom/server')
const icons = requireProject('lucide-react')
const sourcePath =
  '/Users/dragonfly/.codex/visualizations/2026/12/08/01a253b0-6d44-7460-927c-4e458374c73f/quota-priority-sketch.html'
const out =
  '/Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-08-quota-priority-sketch'
const source = fs.readFileSync(sourcePath, 'utf8')
const scripts = Array.from(source.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1])
scripts.forEach((script) => new vm.Script(script))
fs.mkdirSync(out, { recursive: true })
const names = [
  'x',
  'arrow-down-wide-narrow',
  'crown',
  'gem',
  'check',
  'key-round',
  'wifi-off',
  'chevron-left'
]
const iconMarkup = Object.fromEntries(
  names.map((name) => [
    name,
    ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        icons[
          name
            .split('-')
            .map((word) => word[0].toUpperCase() + word.slice(1))
            .join('')
        ]
      )
    )
  ])
)
const localIcons = `globalThis.lucide={createIcons(){const icons=${JSON.stringify(iconMarkup)};document.querySelectorAll("[data-lucide]").forEach(el=>{const markup=icons[el.getAttribute("data-lucide")];if(!markup)return;const t=document.createElement("template");t.innerHTML=markup;const svg=t.content.firstElementChild;svg.setAttribute("class",el.className);svg.setAttribute("aria-hidden","true");el.replaceWith(svg);});}};`
const checks = []
const errors = []
let browser
const check = (name, condition) => {
  assert.ok(condition, name)
  checks.push(name)
}
;(async () => {
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    const page = await browser.newPage({
      viewport: { width: 768, height: 1100 },
      colorScheme: 'light'
    })
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('https://**/*', (route) =>
      route.request().url().includes('lucide')
        ? route.fulfill({ contentType: 'text/javascript', body: localIcons })
        : route.abort()
    )
    await page.goto('file:///private/tmp/quota-priority-preview.html')
    const frame = page.frameLocator('iframe')
    await frame.locator('[data-account-row]').first().waitFor()
    const contentFrame = page.frames().find((item) => item.parentFrame())
    const order = () =>
      frame
        .locator('[data-account-row]')
        .evaluateAll((rows) => rows.map((row) => row.dataset.accountRow))
    check(
      'initial Gemini descending order',
      JSON.stringify(await order()) === JSON.stringify(['spare', 'work', 'dev'])
    )
    check(
      'three known accounts and two unavailable accounts',
      (await frame.locator('[data-account-row]').count()) === 3 &&
        (await frame.locator('[data-error-row]').count()) === 2
    )
    check(
      '0% is visible and distinct from failed requests',
      (await frame.locator('[data-account-row="dev"] .qp-dial[data-zero="true"]').count()) === 1 &&
        (await frame.locator('[data-error-row] .qp-dial').count()) === 0
    )
    const lastGood = await frame.locator('[data-account-row="dev"]').boundingBox()
    const firstBad = await frame.locator('[data-error-row="auth"]').boundingBox()
    check(
      'failed accounts appear below all known accounts',
      firstBad.y > lastGood.y + lastGood.height
    )
    await frame
      .locator('#quota-priority-sketch')
      .screenshot({ path: path.join(out, 'overview-light.png') })
    await frame.locator('[data-sort="claude"]').click()
    check(
      'Claude / GPT order updates independently',
      JSON.stringify(await order()) === JSON.stringify(['work', 'dev', 'spare'])
    )
    await frame.locator('[data-reason="auth"]').click()
    check(
      'authentication cause and remedy are readable',
      (await frame.locator('#qp-reason-auth').isVisible()) &&
        (await frame.locator('#qp-reason-auth').innerText()).includes('重新登录')
    )
    await frame.locator('[data-reason="network"]').click()
    check(
      'timeout cause and remedy are readable',
      (await frame.locator('#qp-reason-network').isVisible()) &&
        (await frame.locator('#qp-reason-network').innerText()).includes('网络或代理')
    )
    await frame
      .locator('#quota-priority-sketch')
      .screenshot({ path: path.join(out, 'failure-reasons.png') })
    await frame.locator('[data-account="work"]').click()
    check(
      'account detail preserves plan and shared quota labels',
      (await frame.locator('#qp-detail .qp-membership').innerText()) === 'Ultra' &&
        (await frame.locator('#qp-detail .qp-shared').innerText()) === '共享'
    )
    check(
      'detail shows both pools and periods',
      (await frame.locator('#qp-detail .qp-dial').count()) === 4
    )
    await frame
      .locator('#quota-priority-sketch')
      .screenshot({ path: path.join(out, 'detail-light.png') })
    await frame.locator('#qp-back').click()
    check(
      'back preserves chosen order',
      JSON.stringify(await order()) === JSON.stringify(['work', 'dev', 'spare'])
    )
    await frame.locator('#qp-close').click()
    check(
      'close returns focus to entry ring',
      (await frame.locator('#qp-panel').isHidden()) &&
        (await contentFrame.evaluate(() => document.activeElement.id === 'qp-entry'))
    )
    await frame.locator('#qp-entry').click()
    check('entry ring reopens panel', await frame.locator('#qp-panel').isVisible())
    await frame.locator('[data-sort="gemini"]').click()
    await frame.locator('[data-reason="auth"]').click()
    await frame.locator('[data-reason="network"]').click()
    await page.emulateMedia({ colorScheme: 'dark' })
    await frame
      .locator('#quota-priority-sketch')
      .screenshot({ path: path.join(out, 'overview-dark.png') })
    const darkBg = await frame
      .locator('.qp-panel')
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    check('dark mode uses dark product surface', darkBg === 'rgb(23, 23, 23)')
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    for (const width of [468, 352]) {
      await page.setViewportSize({ width, height: 1500 })
      check(
        `no horizontal overflow at content width ${width - 32}`,
        await contentFrame.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
        )
      )
    }
    await frame
      .locator('#quota-priority-sketch')
      .screenshot({ path: path.join(out, 'overview-320.png') })
    await frame.locator('[data-account="work"]').click()
    check(
      'detail fits 320px width',
      await contentFrame.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
      )
    )
    check('no runtime errors', errors.length === 0)
    const report = {
      status: 'passed',
      date: '2026-12-08',
      checks,
      runtimeErrors: errors,
      sampleDataOnly: true,
      browser: 'headless Chrome',
      sourcePath,
      preview: '/private/tmp/quota-priority-preview.html'
    }
    fs.writeFileSync(path.join(out, 'verification.json'), `${JSON.stringify(report, null, 2)}\n`)
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } finally {
    if (browser) {
      await browser.close()
    }
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
