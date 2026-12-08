const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { createRequire } = require('node:module')
const projectRequire = createRequire('/Users/dragonfly/codeproject/Tavro/package.json')
const { chromium } = projectRequire('playwright-core')
const React = projectRequire('react')
const { renderToStaticMarkup } = projectRequire('react-dom/server')
const icons = projectRequire('lucide-react')
const sourcePath =
  '/Users/dragonfly/.codex/visualizations/2026/12/08/01a253b0-6d44-7460-927c-4e458374c73f/model-picker-quota-sketch.html'
const outDir =
  '/Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-08-model-picker-quota-sketch'
const source = fs.readFileSync(sourcePath, 'utf8')
const wrapped = spawnSync(
  'python3',
  [
    '/Users/dragonfly/.codex/plugins/cache/openai-curated-remote/visualize/1.0.89/skills/visualize/scripts/render.py',
    sourcePath,
    '/private/tmp/model-picker-quota-preview.html',
    '--force'
  ],
  { encoding: 'utf8' }
)
assert.equal(wrapped.status, 0, wrapped.stderr)
for (const match of source.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  new vm.Script(match[1])
}
assert.ok(Buffer.byteLength(source) < 1000000)
fs.mkdirSync(outDir, { recursive: true })
const iconNames = [
  'x',
  'command',
  'asterisk',
  'sparkles',
  'arrow-down-wide-narrow',
  'crown',
  'gem',
  'check',
  'key-round',
  'wifi-off',
  'chevron-down',
  'chevron-up',
  'chevron-right'
]
const iconMarkup = Object.fromEntries(
  iconNames.map((name) => [
    name,
    renderToStaticMarkup(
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
const check = (name, condition) => {
  assert.ok(condition, name)
  checks.push(name)
}
let browser
;(async () => {
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    const page = await browser.newPage({
      viewport: { width: 768, height: 1400 },
      colorScheme: 'light'
    })
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('https://**/*', (route) =>
      route.request().url().includes('lucide')
        ? route.fulfill({ contentType: 'text/javascript', body: localIcons })
        : route.abort()
    )
    await page.goto('file:///private/tmp/model-picker-quota-preview.html')
    const frame = page.frameLocator('iframe')
    await frame.locator('[data-row]').first().waitFor()
    const contentFrame = page.frames().find((item) => item.parentFrame())
    const order = () =>
      frame.locator('[data-row]').evaluateAll((rows) => rows.map((row) => row.dataset.row))
    const screenshot = (name) =>
      frame.locator('#model-picker-quota-sketch').screenshot({ path: path.join(outDir, name) })
    check(
      'Gemini accounts sorted by five-hour remaining quota',
      JSON.stringify(await order()) === JSON.stringify(['spare', 'work', 'dev'])
    )
    check(
      'three model-family entries visible',
      (await frame.locator('[data-family]').count()) === 3
    )
    check(
      'weekly ring is secondary in size',
      (await frame
        .locator('.mp-dial[data-period="hour"]')
        .first()
        .evaluate((el) => el.clientWidth)) >
        (await frame
          .locator('.mp-dial[data-period="week"]')
          .first()
          .evaluate((el) => el.clientWidth))
    )
    check(
      'membership displayed beside account',
      (await frame.locator('[data-row="work"] .mp-identity-line .mp-plan').innerText()) === 'Ultra'
    )
    const lastGood = await frame.locator('[data-row="dev"]').boundingBox()
    const firstBad = await frame.locator('[data-error-row="auth"]').boundingBox()
    check(
      'failed accounts remain below exhausted accounts',
      firstBad.y > lastGood.y + lastGood.height
    )
    check(
      'failures have clear visible reasons and no fake zero quota',
      (await frame.locator('[data-error-row="auth"] .mp-error-reason').innerText()).includes(
        '凭据已过期'
      ) && (await frame.locator('[data-error-row] .mp-dial').count()) === 0
    )
    await screenshot('picker-light.png')
    await frame.locator('[data-family="claude"]').click()
    check(
      'Claude view changes quota sorting',
      JSON.stringify(await order()) === JSON.stringify(['work', 'dev', 'spare'])
    )
    check(
      'Claude / GPT shared pool is disclosed',
      (await frame.locator('#mp-shared').innerText()).includes('共享额度')
    )
    await frame.locator('[data-family="gpt"]').click()
    check(
      'shared GPT pool preserves corresponding quota order',
      JSON.stringify(await order()) === JSON.stringify(['work', 'dev', 'spare'])
    )
    await frame.locator('[data-family="gemini"]').click()
    await frame.locator('[data-account="spare"]').click()
    check(
      'account reveals model choices',
      (await frame.locator('#mp-models-spare').isVisible()) &&
        (await frame.locator('#mp-models-spare .mp-model').count()) === 2
    )
    await screenshot('models-expanded.png')
    await frame.locator('[data-pick-account="spare"][data-pick-model="Gemini Flash"]').click()
    check(
      'selection updates composer account and model',
      (await frame.locator('#mp-trigger').innerText()).includes('spare@example.com') &&
        (await frame.locator('#mp-selected-model').innerText()) === 'Gemini Flash'
    )
    check(
      'selection closes picker and restores trigger focus',
      (await frame.locator('#mp-picker').isHidden()) &&
        (await contentFrame.evaluate(() => document.activeElement.id === 'mp-trigger'))
    )
    await frame.locator('#mp-trigger').click()
    check(
      'reopen retains selected account',
      (await frame.locator('[data-row="spare"]').getAttribute('data-current')) === 'true'
    )
    await frame.locator('[data-account="dev"]').click()
    check(
      'exhausted quota remains visible with disabled model choices',
      (await frame.locator('#mp-models-dev .mp-model:disabled').count()) === 2
    )
    await frame.locator('[data-account="dev"]').press('Escape')
    check(
      'Escape first closes expanded models',
      (await frame.locator('#mp-models-dev').isHidden()) &&
        (await frame.locator('#mp-picker').isVisible())
    )
    await frame.locator('[data-reason="auth"]').click()
    await frame.locator('[data-reason="network"]').click()
    check(
      'failure remedies expand',
      (await frame.locator('#mp-reason-auth').isVisible()) &&
        (await frame.locator('#mp-reason-network').isVisible())
    )
    await screenshot('failure-remedies.png')
    await frame.locator('.mp-providers [data-provider="openai"]').click()
    check(
      'provider navigation changes account and model scope',
      JSON.stringify(await order()) === JSON.stringify(['code', 'personal']) &&
        (await frame.locator('#mp-families').isHidden())
    )
    await frame.locator('.mp-providers [data-provider="anthropic"]').click()
    check(
      'Claude provider shows its own accounts and membership',
      JSON.stringify(await order()) === JSON.stringify(['write', 'research']) &&
        (await frame.locator('[data-row="write"] .mp-plan').innerText()) === 'Max'
    )
    await frame.locator('.mp-providers [data-provider="google"]').click()
    await frame.locator('[data-reason="auth"]').click()
    await frame.locator('[data-reason="network"]').click()
    await page.emulateMedia({ colorScheme: 'dark' })
    await contentFrame.waitForFunction(
      () =>
        getComputedStyle(document.getElementById('mp-picker')).backgroundColor === 'rgb(23, 23, 23)'
    )
    check(
      'dark mode uses dark surface',
      (await frame.locator('#mp-picker').evaluate((el) => getComputedStyle(el).backgroundColor)) ===
        'rgb(23, 23, 23)'
    )
    await screenshot('picker-dark.png')
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await contentFrame.waitForFunction(
      () =>
        getComputedStyle(document.getElementById('mp-picker')).backgroundColor ===
        'rgb(255, 255, 255)'
    )
    for (const width of [552, 352]) {
      await page.setViewportSize({ width, height: 1600 })
      check(
        `no overflow at content width ${width - 32}`,
        await contentFrame.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
        )
      )
    }
    await screenshot('picker-320.png')
    await frame.locator('[data-account="work"]').click()
    check(
      'expanded models fit narrow screen',
      await contentFrame.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
      )
    )
    check('no browser runtime errors', errors.length === 0)
    const result = {
      status: 'passed',
      date: '2026-12-08',
      scope: 'standalone model picker mockup, synthetic accounts and quota',
      checks,
      errors,
      sourcePath
    }
    fs.writeFileSync(path.join(outDir, 'verification.json'), `${JSON.stringify(result, null, 2)}\n`)
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } finally {
    if (browser) {
      await browser.close()
    }
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
