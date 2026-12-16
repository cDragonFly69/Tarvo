import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const assets = import.meta.dirname
const server = await createServer({
  configFile: 'config/vite.fixtures.config.ts',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error'
})
let browser
const pageErrors = []
const results = {}

try {
  await server.listen()
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.TAVRO_FIXTURES_BROWSER
  })
  const page = await browser.newPage({ viewport: { width: 1100, height: 840 } })
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.setDefaultTimeout(15000)

  const render = async (name, theme, viewport) => {
    if (viewport) {
      await page.setViewportSize(viewport)
    }
    await page.evaluate(
      async ([fixtureName, fixtureTheme]) => {
        const host = window.__tavroComponentFixtureHost
        const entry = (await host.list()).find((item) => item.id.includes(fixtureName))
        if (!entry) {
          throw new Error(fixtureName)
        }
        document.documentElement.dataset.fixtureState = 'waiting'
        await host.render(entry.id, fixtureTheme)
      },
      [name, theme]
    )
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError),
      undefined
    )
  }

  // --- SSE streaming: following must stay monotonic with zero reversals and no view jump ---
  await page.goto(server.resolvedUrls.local[0] + 'fixtures.html?worker=1')
  await page.waitForFunction(() => window.__tavroComponentFixtureHost)
  await render('NativeChatConversationFlow', 'light')
  await page.getByRole('textbox').fill('检查消息列表的跟底和回看。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForSelector('[data-flow-working=true]')

  const stream = (count) =>
    page.evaluate(async (chunkCount) => {
      const view = document.querySelector('[data-native-chat-scroll]')
      const button = document.querySelector('[data-flow-working] button')
      const frames = []
      for (let i = 0; i < chunkCount + 16; i += 1) {
        await new Promise(requestAnimationFrame)
        const y = view.scrollTop
        const h = view.scrollHeight
        frames.push({
          i,
          y,
          h,
          gap: h - view.clientHeight - y,
          top: view.getBoundingClientRect().top
        })
        if (i < chunkCount) {
          button.click()
        }
      }
      return {
        count: chunkCount,
        start: frames[0],
        end: frames.at(-1),
        span: Math.max(...frames.map((frame) => frame.y)) - Math.min(...frames.map((frame) => frame.y)),
        maxGap: Math.max(...frames.map((frame) => frame.gap)),
        reversals: frames.filter((frame, index) => index > 0 && frame.y < frames[index - 1].y - 1),
        viewTops: [...new Set(frames.map((frame) => frame.top))],
        monotonic: frames.every((frame, index) => index === 0 || frame.y >= frames[index - 1].y - 0.5)
      }
    }, count)

  await stream(3)
  const following = await stream(96)
  assert.equal(following.reversals.length, 0, 'following scrollTop must never reverse')
  assert.ok(following.maxGap <= 1.5, `following gap ${following.maxGap}`)
  assert.equal(following.viewTops.length, 1, 'viewport must not jump during streaming')
  assert.ok(following.monotonic)

  const view = page.locator('[data-native-chat-scroll]')
  const resizeTail = (height) =>
    view.evaluate(async (el, nextHeight) => {
      const tail = el.querySelector('[data-native-chat-turn-activity]')
      tail.style.height = nextHeight + 'px'
      for (let i = 0; i < 5; i += 1) {
        await new Promise(requestAnimationFrame)
      }
      return { y: el.scrollTop, gap: el.scrollHeight - el.scrollTop - el.clientHeight }
    }, height)

  const expanded = await resizeTail(540)
  assert.ok(expanded.gap <= 1.5, `expanded following gap ${expanded.gap}`)
  await view.hover()
  await page.mouse.wheel(0, -450)
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-native-chat-scroll]')
    return element.scrollHeight - element.scrollTop - element.clientHeight > 300
  })
  const reading = await stream(1)
  assert.equal(reading.span, 0, 'a reader above the tail must not be pulled back while streaming')
  const collapsed = await resizeTail(28)
  const regrown = await stream(24)
  assert.equal(regrown.span, 0, 'a parked reader must stay put when a collapsed block regrows')
  assert.ok(regrown.start.y <= collapsed.y + 0.5)

  results.sse = { following, expanded, reading, collapsed, regrown }
  console.log('SSE', JSON.stringify(results.sse, null, 2))

  // --- Bot model picker: geometry, readable source names, immediate selection state ---
  const provider = {
    id: `ccs-${'a'.repeat(64)}`,
    name: 'Development API',
    models: ['custom-model', 'second-model']
  }
  const longProvider = {
    id: `ccs-${'b'.repeat(64)}`,
    name: '团队订阅账号 · Google Workspace 企业版（长名称换行验证）'
  }
  const measurePicker = (expectedName) =>
    page.evaluate(
      (providerName) => {
        const dialog = document.querySelector('[role="dialog"]')
        if (!dialog) {
          throw new Error('Popover dialog missing')
        }
        const dialogRect = dialog.getBoundingClientRect()
        const scrollableAncestor = (element) => {
          let node = element.parentElement
          while (node && node !== dialog) {
            const style = getComputedStyle(node)
            if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
              return node
            }
            node = node.parentElement
          }
          return null
        }
        const sourceRow = [...dialog.querySelectorAll('button')].find((button) =>
          button.textContent?.includes(providerName)
        )
        if (!sourceRow) {
          throw new Error(`Source row missing: ${providerName}`)
        }
        const sourceColumn = scrollableAncestor(sourceRow)
        const sourceRect = sourceRow.getBoundingClientRect()
        const columnRect = sourceColumn?.getBoundingClientRect()
        const nameElement = [...sourceRow.querySelectorAll('span')]
          .filter((span) => span.textContent?.trim() === providerName)
          .sort(
            (left, right) =>
              left.getBoundingClientRect().width * left.getBoundingClientRect().height -
              right.getBoundingClientRect().width * right.getBoundingClientRect().height
          )[0]
        if (!nameElement) {
          throw new Error('Provider name element missing')
        }
        const nameRect = nameElement.getBoundingClientRect()
        const nameStyle = getComputedStyle(nameElement)
        const command = dialog.querySelector('[data-slot="command"]')
        const modelColumnWidth = command?.getBoundingClientRect().width ?? 0
        const sourceHeading =
          sourceColumn?.querySelector('[role="group"]')?.getAttribute('aria-label') ?? ''
        return {
          dialog: {
            left: dialogRect.left,
            top: dialogRect.top,
            right: dialogRect.right,
            bottom: dialogRect.bottom,
            width: dialogRect.width,
            height: dialogRect.height
          },
          viewport: { width: innerWidth, height: innerHeight },
          overflow: {
            left: Math.max(0, -dialogRect.left),
            top: Math.max(0, -dialogRect.top),
            right: Math.max(0, dialogRect.right - innerWidth),
            bottom: Math.max(0, dialogRect.bottom - innerHeight)
          },
          margins: {
            left: dialogRect.left,
            top: dialogRect.top,
            right: innerWidth - dialogRect.right,
            bottom: innerHeight - dialogRect.bottom
          },
          sourceName: {
            width: nameRect.width,
            height: nameRect.height,
            whiteSpace: nameStyle.whiteSpace,
            textOverflow: nameStyle.textOverflow,
            scrollWidth: nameElement.scrollWidth,
            clientWidth: nameElement.clientWidth,
            insideColumn: columnRect
              ? nameRect.left >= columnRect.left - 1 &&
                nameRect.right <= columnRect.right + 1 &&
                nameRect.top >= columnRect.top - 1 &&
                nameRect.bottom <= columnRect.bottom + 1
              : true,
            text: nameElement.textContent
          },
          sourceColumn: columnRect
            ? {
                width: columnRect.width,
                scrollable: sourceColumn.scrollHeight > sourceColumn.clientHeight,
                overflowY: getComputedStyle(sourceColumn).overflowY,
                heading: sourceHeading
              }
            : null,
          sourceRowWidth: sourceRect.width,
          modelColumnWidth,
          noHorizontalOverflow: dialog.scrollWidth <= dialog.clientWidth + 1,
          modelOptions: [...dialog.querySelectorAll('[role="option"]')].map((row) =>
            row.textContent?.trim()
          ),
          rowText: sourceRow.textContent?.trim()
        }
      },
      expectedName
    )

  const checkGeometry = (measurement, label) => {
    assert.deepEqual(measurement.overflow, { left: 0, top: 0, right: 0, bottom: 0 }, `${label} overflow`)
    assert.ok(measurement.dialog.width > 200 && measurement.dialog.height > 200, `${label} size`)
    assert.ok(measurement.noHorizontalOverflow, `${label} horizontal overflow`)
    assert.ok(measurement.sourceName.width >= 80, `${label} source name width`)
    assert.ok(measurement.sourceName.height >= 16, `${label} source name height`)
    assert.ok(measurement.sourceName.insideColumn, `${label} source name clipped by column`)
    assert.ok(
      measurement.sourceName.whiteSpace !== 'nowrap' ||
        measurement.sourceName.scrollWidth <= measurement.sourceName.clientWidth + 1,
      `${label} source name truncated`
    )
    assert.ok(measurement.sourceColumn, `${label} source column missing`)
    assert.ok(measurement.modelColumnWidth >= 200, `${label} model column width`)
    assert.ok(measurement.modelOptions.length > 0, `${label} model options missing`)
  }

  const readState = () =>
    page.evaluate(() => JSON.parse(document.querySelector('[data-bot-picker-state]').textContent))

  const clickSource = (name) =>
    page.evaluate((providerName) => {
      const dialog = document.querySelector('[role="dialog"]')
      const row = [...dialog.querySelectorAll('button')].find((button) =>
        button.textContent?.includes(providerName)
      )
      if (!row) {
        throw new Error(`Source row missing: ${providerName}`)
      }
      row.click()
    }, name)

  const clickModel = (label) =>
    page.evaluate((modelLabel) => {
      const dialog = document.querySelector('[role="dialog"]')
      const option = [...dialog.querySelectorAll('[role="option"]')].find((row) =>
        row.textContent?.includes(modelLabel)
      )
      if (!option) {
        throw new Error(`Model option missing: ${modelLabel}`)
      }
      option.click()
    }, label)

  const screenshotClip = async () => {
    const clip = await page.evaluate(() => JSON.parse(document.documentElement.dataset.fixtureClip))
    return clip
  }

  const themeShots = {}
  for (const theme of ['light', 'dark']) {
    await render('BotApiModelPicker:catalog', theme, { width: 1100, height: 840 })
    const measurement = await measurePicker(provider.name)
    checkGeometry(measurement, `${theme} standard`)
    const before = await readState()
    assert.deepEqual(before, {})
    let clip = await screenshotClip()
    await page.screenshot({
      path: join(assets, `bot-picker-${theme}.png`),
      clip
    })
    await clickSource(provider.name)
    await page.waitForFunction(
      (providerId) =>
        JSON.parse(document.querySelector('[data-bot-picker-state]').textContent).providerId ===
        providerId,
      provider.id
    )
    const afterSource = await readState()
    assert.equal(afterSource.providerId, provider.id)
    assert.equal(afterSource.model, 'custom-model')
    const triggerAfterSource = await page
      .locator('#component-fixture-frame button[aria-haspopup="dialog"]')
      .innerText()
    assert.ok(triggerAfterSource.includes(provider.name))
    assert.ok(triggerAfterSource.includes('custom-model'))
    await clickModel('Second model')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
    const afterModel = await readState()
    assert.equal(afterModel.providerId, provider.id)
    assert.equal(afterModel.model, 'second-model')
    const triggerAfterModel = await page
      .locator('#component-fixture-frame button[aria-haspopup="dialog"]')
      .innerText()
    assert.ok(triggerAfterModel.includes('second-model'))
    themeShots[theme] = { measurement, afterSource, afterModel }
  }

  await render('BotApiModelPicker:longName', 'light', { width: 1100, height: 840 })
  const longMeasurement = await measurePicker(longProvider.name)
  checkGeometry(longMeasurement, 'long name')
  assert.ok(longMeasurement.sourceName.height > 30, 'long provider name should wrap')

  await render('BotApiModelPicker:catalogNarrow', 'dark', { width: 520, height: 420 })
  const narrow = await measurePicker(provider.name)
  assert.deepEqual(narrow.overflow, { left: 0, top: 0, right: 0, bottom: 0 }, 'narrow overflow')
  assert.ok(narrow.noHorizontalOverflow, 'narrow horizontal overflow')
  assert.ok(narrow.sourceName.width >= 80, 'narrow source name width')
  assert.ok(narrow.sourceName.insideColumn, 'narrow source name clipped')
  assert.ok(narrow.modelColumnWidth >= 200, 'narrow model column width')
  const narrowClip = await screenshotClip()
  await page.screenshot({
    path: join(assets, 'bot-picker-narrow-dark.png'),
    clip: narrowClip
  })

  results.botPicker = {
    standard: themeShots,
    longName: longMeasurement,
    narrow
  }
  console.log('BOT', JSON.stringify(results.botPicker, null, 2))
  assert.deepEqual(pageErrors, [], 'page errors')
  writeFileSync(join(assets, 'verify-results.json'), JSON.stringify(results, null, 2) + '\n')
} finally {
  await browser?.close()
  await server.close()
}
