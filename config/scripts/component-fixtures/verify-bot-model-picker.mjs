import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = path.resolve('docs/reports/assets/2026-12-16-bot-model-picker-three-col-layout')
const stressFixture = 'bots/BotApiModelPicker:catalogStress'
const narrowFixture = 'bots/BotApiModelPicker:catalogNarrow'

async function launchHeadlessBrowser() {
  const override = process.env.TAVRO_FIXTURES_BROWSER
  const attempts = [
    ...(override ? [{ label: override, options: { executablePath: override } }] : []),
    { label: 'playwright chromium-headless-shell', options: {} },
    { label: 'installed Chrome', options: { channel: 'chrome' } },
    { label: 'installed Edge', options: { channel: 'msedge' } }
  ]
  const failures = []
  for (const attempt of attempts) {
    try {
      return await chromium.launch({ headless: true, ...attempt.options })
    } catch (error) {
      failures.push(`${attempt.label}: ${String(error?.message ?? error).split('\n')[0]}`)
    }
  }
  throw new Error(`No headless Chromium found.\n${failures.join('\n')}`)
}

await mkdir(outDir, { recursive: true })
const { url } = await ensureFixtureServer()
const browser = await launchHeadlessBrowser()
const results = { generatedAt: new Date().toISOString(), viewports: [], desktop: {}, narrow: {} }

async function renderFixture(page, id, theme) {
  await page.evaluate(
    ([fixtureId, fixtureTheme]) =>
      window.__tavroComponentFixtureHost.render(fixtureId, fixtureTheme),
    [id, theme]
  )
  await page.waitForFunction(
    () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState ?? ''),
    undefined,
    { timeout: 60000 }
  )
  const failure = await page.evaluate(() => document.documentElement.dataset.fixtureError)
  assert.equal(failure, undefined, `${id} [${theme}] render failed: ${failure}`)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
}

async function measure(page) {
  return page.evaluate(() => {
    const round = (value) => Math.round(value * 100) / 100
    const rectOf = (element) => {
      if (!element) {
        return null
      }
      const rect = element.getBoundingClientRect()
      return {
        left: round(rect.left),
        top: round(rect.top),
        right: round(rect.right),
        bottom: round(rect.bottom),
        width: round(rect.width),
        height: round(rect.height)
      }
    }
    const styleInfo = (element) =>
      element
        ? {
            overflowY: getComputedStyle(element).overflowY,
            overflowX: getComputedStyle(element).overflowX,
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight,
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            scrollTop: element.scrollTop
          }
        : null
    const popover = document.querySelector('[data-slot="popover-content"]')
    const brandCol = document.querySelector('[data-model-picker-col="brands"]')
    const sourceCol = document.querySelector('[data-model-picker-col="sources"]')
    const modelCol = document.querySelector('[data-model-picker-col="models"]')
    const brandRail = document.querySelector('[data-model-brand-scroll]')
    const sourceRail = document.querySelector('[data-model-source-scroll]')
    const modelSearch = modelCol?.querySelector('[data-model-picker-search]') ?? null
    const modelRail = modelCol?.querySelector('[data-model-picker-scroll]') ?? null
    const rows = [...document.querySelectorAll('[data-provider-source-row]')].map((row) => {
      const name = row.querySelector('[data-provider-source-name]')
      const headline = row.querySelector('[data-provider-source-headline]')
      const meta = row.querySelector('[data-provider-source-meta]')
      const nameStyle = name ? getComputedStyle(name) : null
      return {
        id: row.dataset.providerId,
        name: name?.textContent?.trim() ?? '',
        title: name?.getAttribute('title') ?? null,
        rowRect: rectOf(row),
        nameRect: rectOf(name),
        headlineRect: rectOf(headline),
        metaRect: rectOf(meta),
        nameClientWidth: name?.clientWidth ?? 0,
        nameScrollWidth: name?.scrollWidth ?? 0,
        textOverflow: nameStyle?.textOverflow ?? null,
        hasStatus: Boolean(row.querySelector('[data-provider-source-status]')),
        hasModelCount: Boolean(row.querySelector('[data-provider-source-model-count]')),
        typeTag:
          row.querySelector('[data-provider-type-tag]')?.getAttribute('data-provider-type-tag') ??
          null
      }
    })
    const options = modelRail
      ? [...modelRail.querySelectorAll('[role="option"]')].map((option) => {
          const idElement = option.querySelector('[data-model-id]')
          return {
            text: option.textContent?.trim() ?? '',
            rect: rectOf(option),
            modelId: idElement?.textContent ?? null,
            modelIdClass: idElement?.className ?? null,
            modelIdRect: rectOf(idElement)
          }
        })
      : []
    const brandItems = [...document.querySelectorAll('button[data-model-brand]')].map((button) => ({
      brand: button.dataset.modelBrand,
      rect: rectOf(button)
    }))
    return {
      viewport: { width: innerWidth, height: innerHeight },
      docScrollWidth: document.documentElement.scrollWidth,
      popover: rectOf(popover),
      brandCol: rectOf(brandCol),
      sourceCol: rectOf(sourceCol),
      modelCol: rectOf(modelCol),
      brandRail: { rect: rectOf(brandRail), ...styleInfo(brandRail) },
      sourceRail: { rect: rectOf(sourceRail), ...styleInfo(sourceRail) },
      modelSearch: {
        rect: rectOf(modelSearch),
        insideRail: Boolean(modelRail?.contains(modelSearch))
      },
      modelRail: { rect: rectOf(modelRail), ...styleInfo(modelRail) },
      rows,
      brandItems,
      options
    }
  })
}

async function scrollAndCheck(page) {
  return page.evaluate(async () => {
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const round = (value) => Math.round(value * 100) / 100
    const rectOf = (element) => {
      const rect = element.getBoundingClientRect()
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height
      }
    }
    const brandRail = document.querySelector('[data-model-brand-scroll]')
    const sourceRail = document.querySelector('[data-model-source-scroll]')
    const modelRail = document.querySelector(
      '[data-model-picker-col="models"] [data-model-picker-scroll]'
    )
    const search = document.querySelector('[data-model-picker-search]')
    const searchTopBefore = rectOf(search).top
    const sourceTopBefore = sourceRail.scrollTop
    const modelTopBefore = modelRail.scrollTop

    brandRail.scrollTop = brandRail.scrollHeight
    await frame()
    const brandScrollTop = brandRail.scrollTop
    const brandMax = brandRail.scrollHeight - brandRail.clientHeight
    const mistral = document.querySelector('button[data-model-brand="mistral"]')
    const other = document.querySelector('button[data-model-brand="other"]')
    const brandRailRect = rectOf(brandRail)
    const mistralRect = rectOf(mistral)
    const otherRect = rectOf(other)
    const sourceUntouchedAfterBrand = sourceRail.scrollTop === sourceTopBefore
    const modelUntouchedAfterBrand = modelRail.scrollTop === modelTopBefore

    sourceRail.scrollTop = sourceRail.scrollHeight
    await frame()
    const sourceScrollTop = sourceRail.scrollTop
    const sourceMax = sourceRail.scrollHeight - sourceRail.clientHeight
    const sourceRows = [...sourceRail.querySelectorAll('[data-provider-source-row]')]
    const lastRowRect = rectOf(sourceRows.at(-1))
    const sourceRailRect = rectOf(sourceRail)

    let searchTopAfter = searchTopBefore
    let lastOptionRect = null
    let modelRailRect = rectOf(modelRail)
    if (modelRail) {
      modelRail.scrollTop = modelRail.scrollHeight
      await frame()
      const options = [...modelRail.querySelectorAll('[role="option"]')]
      lastOptionRect = rectOf(options.at(-1))
      modelRailRect = rectOf(modelRail)
      searchTopAfter = rectOf(search).top
    }

    return {
      brand: {
        scrollTop: round(brandScrollTop),
        maxScroll: round(brandMax),
        railRect: brandRailRect,
        mistralRect,
        mistralFullyVisible:
          mistralRect.top >= brandRailRect.top - 0.5 &&
          mistralRect.bottom <= brandRailRect.bottom + 0.5 &&
          mistralRect.height > 0,
        otherFullyVisible:
          otherRect.top >= brandRailRect.top - 0.5 &&
          otherRect.bottom <= brandRailRect.bottom + 0.5 &&
          otherRect.height > 0,
        sourceUntouchedAfterBrand,
        modelUntouchedAfterBrand
      },
      sources: {
        scrollTop: round(sourceScrollTop),
        maxScroll: round(sourceMax),
        railRect: sourceRailRect,
        lastRowRect,
        lastRowFullyVisible:
          lastRowRect.top >= sourceRailRect.top - 0.5 &&
          lastRowRect.bottom <= sourceRailRect.bottom + 0.5 &&
          lastRowRect.height > 0
      },
      models: {
        scrollTop: round(modelRail?.scrollTop ?? 0),
        maxScroll: round(modelRail ? modelRail.scrollHeight - modelRail.clientHeight : 0),
        railRect: modelRailRect,
        lastOptionRect,
        lastOptionFullyVisible:
          Boolean(lastOptionRect) &&
          lastOptionRect.top >= modelRailRect.top - 0.5 &&
          lastOptionRect.bottom <= modelRailRect.bottom + 0.5 &&
          lastOptionRect.height > 0,
        searchTopBefore: round(searchTopBefore),
        searchTopAfter: round(searchTopAfter)
      }
    }
  })
}

async function captureClip(page, filePath) {
  const clip = await page.evaluate(() => {
    const elements = [
      document.getElementById('component-fixture-frame'),
      ...document.querySelectorAll('[data-slot="popover-content"]')
    ].filter((element) => element instanceof HTMLElement)
    const rects = elements.map((element) => element.getBoundingClientRect())
    const padding = 8
    const left = Math.max(0, Math.min(...rects.map((rect) => rect.left)) - padding)
    const top = Math.max(0, Math.min(...rects.map((rect) => rect.top)) - padding)
    const right = Math.min(innerWidth, Math.max(...rects.map((rect) => rect.right)) + padding)
    const bottom = Math.min(innerHeight, Math.max(...rects.map((rect) => rect.bottom)) + padding)
    return { x: left, y: top, width: right - left, height: bottom - top }
  })
  await page.screenshot({ path: filePath, clip, animations: 'disabled' })
}

function assertWithinViewport(rect, viewport, label) {
  assert.ok(rect, `${label}: missing rect`)
  assert.ok(rect.left >= -0.5, `${label}: left ${rect.left} < 0`)
  assert.ok(rect.top >= -0.5, `${label}: top ${rect.top} < 0`)
  assert.ok(rect.right <= viewport.width + 0.5, `${label}: right ${rect.right} > ${viewport.width}`)
  assert.ok(
    rect.bottom <= viewport.height + 0.5,
    `${label}: bottom ${rect.bottom} > ${viewport.height}`
  )
}

function assertDesktopGeometry(metrics, scroll, theme) {
  const { popover, viewport } = metrics
  assertWithinViewport(popover, viewport, `${theme} popover`)
  assert.ok(Math.abs(popover.width - 760) <= 1.5, `${theme}: popover width ${popover.width} != 760`)
  assert.ok(
    Math.abs(popover.height - 500) <= 1.5,
    `${theme}: popover height ${popover.height} != 500`
  )
  assert.ok(
    Math.abs(metrics.brandCol.width - 78) <= 1.5,
    `${theme}: brand column width ${metrics.brandCol.width} != 78`
  )
  assert.ok(
    metrics.sourceCol.width <= 274.5 && metrics.sourceCol.width >= 219.5,
    `${theme}: source column width ${metrics.sourceCol.width} outside [220, 274]`
  )
  assert.ok(
    metrics.modelCol.width > 300,
    `${theme}: model column width ${metrics.modelCol.width} too small`
  )
  assert.ok(
    metrics.brandCol.width + metrics.sourceCol.width + metrics.modelCol.width <=
      popover.width + 0.5,
    `${theme}: columns overflow popover`
  )
  for (const col of [metrics.brandCol, metrics.sourceCol, metrics.modelCol]) {
    assert.ok(
      col.left >= popover.left - 0.5 && col.right <= popover.right + 0.5,
      `${theme}: column outside popover horizontally`
    )
    assert.ok(col.bottom <= popover.bottom + 0.5, `${theme}: column outside popover vertically`)
  }

  assert.equal(metrics.brandRail.overflowY, 'auto')
  assert.equal(metrics.brandRail.overflowX, 'hidden')
  assert.ok(
    metrics.brandRail.scrollHeight > metrics.brandRail.clientHeight,
    `${theme}: brand rail does not scroll`
  )
  assert.ok(
    metrics.brandRail.scrollWidth <= metrics.brandRail.clientWidth + 1,
    `${theme}: brand rail horizontal overflow`
  )
  assert.deepEqual(
    metrics.brandItems.map((item) => item.brand),
    [
      'openai',
      'anthropic',
      'xai',
      'google',
      'deepseek',
      'zhipu',
      'qwen',
      'kimi',
      'minimax',
      'mistral',
      'other'
    ]
  )
  assert.ok(
    scroll.brand.scrollTop > 0 && Math.abs(scroll.brand.scrollTop - scroll.brand.maxScroll) <= 1,
    `${theme}: brand rail did not scroll to bottom`
  )
  assert.ok(scroll.brand.mistralFullyVisible, `${theme}: Mistral clipped after scrolling to bottom`)
  assert.ok(
    scroll.brand.otherFullyVisible,
    `${theme}: Other brand clipped after scrolling to bottom`
  )
  assert.ok(
    scroll.brand.sourceUntouchedAfterBrand && scroll.brand.modelUntouchedAfterBrand,
    `${theme}: brand scroll moved another column`
  )
  assert.ok(
    scroll.brand.railRect.bottom <= popover.bottom + 0.5,
    `${theme}: brand rail clipped by popover bottom`
  )

  assert.equal(metrics.sourceRail.overflowY, 'auto')
  assert.ok(
    metrics.sourceRail.scrollHeight > metrics.sourceRail.clientHeight,
    `${theme}: source rail does not scroll`
  )
  assert.ok(
    metrics.sourceRail.scrollWidth <= metrics.sourceRail.clientWidth + 1,
    `${theme}: source rail horizontal overflow`
  )
  assert.ok(
    scroll.sources.scrollTop > 0 &&
      Math.abs(scroll.sources.scrollTop - scroll.sources.maxScroll) <= 1,
    `${theme}: source rail did not scroll to bottom`
  )
  assert.ok(scroll.sources.lastRowFullyVisible, `${theme}: last source row clipped after scrolling`)

  assert.ok(
    metrics.rows.length >= 8,
    `${theme}: expected provider rows, got ${metrics.rows.length}`
  )
  for (const row of metrics.rows) {
    assert.ok(row.name.length > 0, `${theme}: empty provider name`)
    assert.equal(row.title, row.name, `${theme}: provider name title mismatch for ${row.name}`)
    assert.ok(
      row.nameRect.width > 0 && row.nameClientWidth > 0,
      `${theme}: provider name squeezed to 0px: ${row.name}`
    )
    assert.ok(
      row.nameRect.width >= 24,
      `${theme}: provider name width ${row.nameRect.width} too small: ${row.name}`
    )
    assert.ok(
      row.textOverflow === 'ellipsis',
      `${theme}: provider name not ellipsized: ${row.name}`
    )
    assert.ok(
      row.headlineRect.bottom <= row.metaRect.top + 0.5,
      `${theme}: headline and meta share a line: ${row.name}`
    )
    assert.ok(row.hasStatus, `${theme}: missing status in meta line: ${row.name}`)
  }
  const byName = new Map(metrics.rows.map((row) => [row.name, row]))
  assert.ok(byName.has('xsj-1000'))
  assert.ok(byName.has('客户端当前配置'))
  assert.ok(byName.has('团队订阅账号 · Google Workspace 企业版（长名称截断与标题悬停验证）'))
  assert.ok(byName.has('owner@example.com'))
  assert.ok(byName.get('xsj-1000').hasModelCount)
  assert.equal(byName.get('xsj-1000').typeTag, 'default')

  assert.equal(metrics.modelRail.overflowY, 'auto')
  assert.ok(
    metrics.modelRail.scrollHeight > metrics.modelRail.clientHeight,
    `${theme}: model rail does not scroll`
  )
  assert.ok(
    metrics.modelRail.scrollWidth <= metrics.modelRail.clientWidth + 1,
    `${theme}: model rail horizontal overflow`
  )
  assert.equal(
    metrics.modelSearch.insideRail,
    false,
    `${theme}: search is inside the scrolling list`
  )
  assert.ok(
    Math.abs(scroll.models.searchTopBefore - scroll.models.searchTopAfter) <= 0.5,
    `${theme}: search moved while scrolling models`
  )
  assert.ok(scroll.models.scrollTop > 0, `${theme}: model rail did not scroll`)
  assert.ok(scroll.models.lastOptionFullyVisible, `${theme}: last model clipped after scrolling`)
  assert.ok(metrics.options.length >= 9, `${theme}: expected models, got ${metrics.options.length}`)
  const firstOption = metrics.options.find((option) =>
    option.text.includes('GPT-5.5 Codex Preview（长名称模型换行验证）')
  )
  assert.ok(firstOption, `${theme}: long model name missing`)
  assert.equal(firstOption.modelId, 'openai/gpt-5.5-codex-preview-long-model-id')
  assert.ok(firstOption.modelIdClass.includes('font-mono'))
  assert.ok(firstOption.modelIdClass.includes('text-2xs'))
  assert.ok(firstOption.modelIdClass.includes('text-muted-foreground'))
  assert.ok(firstOption.modelIdClass.includes('break-all'))
  assert.ok(firstOption.modelIdRect.width > 0, `${theme}: model ID width 0`)
  assert.ok(
    firstOption.rect.right <= metrics.modelRail.rect.right + 0.5,
    `${theme}: model card overflows rail`
  )
}

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))

  for (const theme of ['light', 'dark']) {
    await renderFixture(page, stressFixture, theme)
    await captureClip(page, path.join(outDir, `bot-model-picker-${theme}.png`))
    const metrics = await measure(page)
    const scroll = await scrollAndCheck(page)
    assertDesktopGeometry(metrics, scroll, theme)
    await captureClip(page, path.join(outDir, `bot-model-picker-${theme}-scrolled.png`))
    results.viewports.push({ name: 'desktop', width: 1280, height: 900, theme })
    results.desktop[theme] = { metrics, scroll }
  }

  await page.setViewportSize({ width: 600, height: 760 })
  await renderFixture(page, narrowFixture, 'light')
  const narrow600 = await measure(page)
  assertWithinViewport(narrow600.popover, narrow600.viewport, 'narrow-600 popover')
  assert.ok(
    Math.abs(narrow600.popover.width - 576) <= 1.5,
    `narrow-600 popover width ${narrow600.popover.width}`
  )
  assert.ok(
    Math.abs(narrow600.popover.height - 500) <= 1.5,
    `narrow-600 popover height ${narrow600.popover.height}`
  )
  assert.ok(
    Math.abs(narrow600.brandCol.width - 78) <= 1.5,
    `narrow-600 brand width ${narrow600.brandCol.width}`
  )
  assert.ok(
    narrow600.sourceCol.width >= 219.5 && narrow600.sourceCol.width <= 274.5,
    `narrow-600 source width ${narrow600.sourceCol.width}`
  )
  assert.ok(narrow600.modelCol.width > 0, `narrow-600 model width ${narrow600.modelCol.width}`)
  assert.ok(
    narrow600.sourceRail.scrollWidth <= narrow600.sourceRail.clientWidth + 1,
    'narrow-600 source horizontal overflow'
  )
  assert.ok(
    narrow600.modelRail.scrollWidth <= narrow600.modelRail.clientWidth + 1,
    'narrow-600 model horizontal overflow'
  )
  await captureClip(page, path.join(outDir, 'bot-model-picker-narrow-600.png'))
  results.narrow.width600 = narrow600
  results.viewports.push({ name: 'narrow-600', width: 600, height: 760, theme: 'light' })

  await page.setViewportSize({ width: 460, height: 720 })
  await renderFixture(page, narrowFixture, 'dark')
  const narrow460 = await measure(page)
  assertWithinViewport(narrow460.popover, narrow460.viewport, 'narrow-460 popover')
  assert.ok(
    Math.abs(narrow460.popover.width - 436) <= 1.5,
    `narrow-460 popover width ${narrow460.popover.width}`
  )
  assert.ok(
    Math.abs(narrow460.popover.height - 500) <= 1.5,
    `narrow-460 popover height ${narrow460.popover.height}`
  )
  assert.ok(
    narrow460.brandCol.width === 0,
    `narrow-460 brand column should hide, got ${narrow460.brandCol.width}`
  )
  assert.ok(
    narrow460.sourceCol.left >= narrow460.popover.left - 0.5 &&
      narrow460.sourceCol.right <= narrow460.popover.right + 0.5,
    'narrow-460 source column overflow'
  )
  assert.ok(
    narrow460.modelCol.left >= narrow460.popover.left - 0.5 &&
      narrow460.modelCol.right <= narrow460.popover.right + 0.5,
    'narrow-460 model column overflow'
  )
  assert.ok(
    narrow460.sourceRail.scrollWidth <= narrow460.sourceRail.clientWidth + 1,
    'narrow-460 source horizontal overflow'
  )
  assert.ok(
    narrow460.modelRail.scrollWidth <= narrow460.modelRail.clientWidth + 1,
    'narrow-460 model horizontal overflow'
  )
  await captureClip(page, path.join(outDir, 'bot-model-picker-narrow-460.png'))
  results.narrow.width460 = narrow460
  results.viewports.push({ name: 'narrow-460', width: 460, height: 720, theme: 'dark' })

  await writeFile(path.join(outDir, 'geometry.json'), `${JSON.stringify(results, null, 2)}\n`)
  console.log(
    `PASS: desktop light/dark popovers 760x500, 3 independent scroll columns, ${results.desktop.dark.metrics.rows.length} source rows, ${results.desktop.dark.metrics.options.length} models; narrow 600 and 460 fit viewport.`
  )
} finally {
  await browser.close()
  await stopFixtureServer()
}
