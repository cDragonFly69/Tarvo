import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-17-chat-typography-t3code-orca-reuse'

function parseColor(value) {
  const srgb = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?/.exec(value)
  if (srgb) {
    return {
      channels: srgb.slice(1, 4).map((part) => Number(part)),
      alpha: srgb[4] === undefined ? 1 : Number(srgb[4])
    }
  }
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(value)
  if (rgb) {
    return {
      channels: rgb.slice(1, 4).map((part) => Number(part) / 255),
      alpha: rgb[4] === undefined ? 1 : Number(rgb[4])
    }
  }
  throw new Error(`Unsupported color value: ${value}`)
}

function composite(color, backdrop) {
  return color.channels.map(
    (channel, index) => channel * color.alpha + backdrop[index] * (1 - color.alpha)
  )
}

function luminance(channels) {
  const [r, g, b] = channels.map((channel) => {
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    return linear
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(foreground, background, canvas) {
  const backdrop = composite(parseColor(canvas), [1, 1, 1])
  const backgroundChannels = composite(parseColor(background), backdrop)
  const foregroundChannels = composite(parseColor(foreground), backgroundChannels)
  const a = luminance(foregroundChannels)
  const b = luminance(backgroundChannels)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function px(value) {
  return Number.parseFloat(value)
}

function assertClose(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= 0.011, `${message}: ${actual} != ${expected}`)
}

async function render(page, id, theme) {
  await page.evaluate(
    ([fixtureId, fixtureTheme]) =>
      window.__tavroComponentFixtureHost.render(fixtureId, fixtureTheme),
    [id, theme]
  )
  await page.waitForFunction(
    () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
    undefined,
    { timeout: 60000 }
  )
  const error = await page.evaluate(() => document.documentElement.dataset.fixtureError)
  assert.equal(error, undefined, `${id} (${theme}) failed: ${error}`)
}

await mkdir(outDir, { recursive: true })
let browser
try {
  const { url } = await ensureFixtureServer()
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TAVRO_FIXTURES_BROWSER
      ? { executablePath: process.env.TAVRO_FIXTURES_BROWSER }
      : { channel: 'chrome' })
  })
  const page = await browser.newPage({
    viewport: { width: 900, height: 900 },
    deviceScaleFactor: 2
  })
  page.on('pageerror', (error) => console.error('pageerror', error.message))
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))

  for (const mode of ['light', 'dark']) {
    await render(page, 'native-chat/NativeChatTypography:showcase', mode)
    const metrics = await page.evaluate(() => {
      const pick = (selector) => {
        const element = document.querySelector(selector)
        assertExists(element, selector)
        const style = getComputedStyle(element)
        const rect = element.getBoundingClientRect()
        return {
          fontSize: style.fontSize,
          lineHeight: style.lineHeight,
          fontWeight: style.fontWeight,
          letterSpacing: style.letterSpacing,
          fontFamily: style.fontFamily,
          webkitFontSmoothing: style.webkitFontSmoothing,
          textRendering: style.textRendering,
          color: style.color,
          backgroundColor: style.backgroundColor,
          borderTopColor: style.borderTopColor,
          borderTopWidth: style.borderTopWidth,
          borderRadius: style.borderRadius,
          padding: style.padding,
          height: rect.height
        }
      }
      const assertExists = (element, selector) => {
        if (!element) {
          throw new Error(`Missing element: ${selector}`)
        }
      }
      const showcase = document.querySelector('[data-native-chat-typography-showcase]')
      assertExists(showcase, '[data-native-chat-typography-showcase]')
      const canvas = getComputedStyle(showcase).backgroundColor
      const header = document.querySelector(
        '[data-showcase-section="live"] [data-native-chat-tool-run-header]'
      )
      assertExists(header, 'live summary header')
      const summaryTextNodes = [...header.querySelectorAll('*')]
        .filter((element) =>
          [...element.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 0
          )
        )
        .map((element) => {
          const style = getComputedStyle(element)
          return {
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            letterSpacing: style.letterSpacing
          }
        })
      const previewRows = document.querySelector('.native-chat-activity-preview-rows')
      assertExists(previewRows, '.native-chat-activity-preview-rows')
      const markdown = document.querySelector(
        '[data-showcase-section="prose"] .native-chat-markdown'
      )
      assertExists(markdown, '.native-chat-markdown')
      const heading = document.createElement('h2')
      heading.textContent = '排版标题'
      markdown.prepend(heading)
      const headingStyle = getComputedStyle(heading)
      const headingMetrics = {
        fontSize: headingStyle.fontSize,
        letterSpacing: headingStyle.letterSpacing
      }
      heading.remove()
      return {
        canvas,
        summaryTextNodes,
        heading: headingMetrics,
        previewRowsMaxHeight: getComputedStyle(previewRows).maxHeight,
        body: pick('[data-showcase-section="prose"] p'),
        strong: pick('[data-showcase-section="prose"] strong'),
        inlineCode: pick('[data-showcase-section="prose"] code'),
        listItemHeight: document
          .querySelector('[data-showcase-section="prose"] li')
          .getBoundingClientRect().height,
        summary: pick(
          '[data-showcase-section="live"] [data-native-chat-tool-run-header] .min-w-0.flex-1.truncate'
        ),
        previewThought: pick('[data-native-chat-activity-preview-row="thought"] span'),
        previewCommand: pick('[data-native-chat-activity-preview-row="tool"] span.font-mono'),
        previewRead: pick('[data-native-chat-activity-preview-row="tool"] span.text-chat-preview'),
        expandedRow: pick('[data-showcase-section="expanded"] [data-native-chat-tool-line]'),
        expandedTarget: pick(
          '[data-showcase-section="expanded"] [data-native-chat-tool-line] span.font-mono'
        )
      }
    })

    console.log(`== ${mode} typography ==`)
    console.log(JSON.stringify(metrics, null, 2))

    assert.equal(metrics.body.fontSize, '14px')
    assert.equal(metrics.body.lineHeight, '23px')
    const bodyRatio = px(metrics.body.lineHeight) / px(metrics.body.fontSize)
    assert.ok(bodyRatio >= 1.6 && bodyRatio <= 1.65, `body line-height ratio ${bodyRatio}`)
    assert.equal(metrics.body.fontWeight, '400')
    assertClose(px(metrics.body.letterSpacing), -0.154, 'body tracking')
    assert.ok(metrics.body.fontFamily.startsWith('"SF Pro Text"'))
    assert.ok(metrics.body.fontFamily.includes('"PingFang SC"'))
    assert.ok(metrics.body.fontFamily.includes('"Hiragino Sans GB"'))
    assert.equal(metrics.body.webkitFontSmoothing, 'antialiased')
    assert.equal(metrics.body.textRendering, 'optimizelegibility')
    assert.equal(metrics.strong.fontWeight, '700')
    assertClose(
      px(metrics.heading.letterSpacing),
      px(metrics.heading.fontSize) * -0.015,
      'heading tracking'
    )

    assertClose(px(metrics.inlineCode.fontSize), 12.32, 'inline code size')
    assertClose(px(metrics.inlineCode.lineHeight), 16.632, 'inline code line height')
    assert.equal(metrics.inlineCode.fontWeight, '400')
    assert.equal(metrics.inlineCode.borderTopWidth, '0px')
    assert.equal(metrics.inlineCode.borderRadius, '4px')
    assert.equal(metrics.inlineCode.padding, '1.232px 4.312px')
    assert.ok(
      metrics.inlineCode.height < metrics.listItemHeight,
      'inline code chip must not stretch the prose line box'
    )

    assert.equal(metrics.summary.fontSize, '13px')
    assert.equal(metrics.summary.lineHeight, '19px')
    assert.equal(metrics.summary.fontWeight, '400')
    assertClose(px(metrics.summary.letterSpacing), -0.065, 'summary tracking')
    assert.deepEqual(
      new Set(
        metrics.summaryTextNodes.map(
          (entry) => `${entry.fontSize}/${entry.fontWeight}/${entry.letterSpacing}`
        )
      ),
      new Set(['13px/400/-0.065px'])
    )
    assert.equal(metrics.previewRowsMaxHeight, '63.5px')

    assert.equal(metrics.previewThought.fontSize, '12.5px')
    assert.equal(metrics.previewThought.lineHeight, '18.5px')
    assert.equal(metrics.previewThought.fontWeight, '400')
    assert.equal(metrics.previewCommand.fontSize, '12px')
    assert.equal(metrics.previewCommand.lineHeight, '17.5px')
    assert.equal(metrics.previewCommand.fontWeight, '400')
    assert.equal(metrics.previewCommand.textRendering, 'optimizelegibility')
    assert.equal(metrics.previewRead.fontSize, '12.5px')
    assert.equal(metrics.previewRead.lineHeight, '18.5px')
    assert.equal(metrics.previewRead.fontWeight, '400')

    assert.equal(metrics.expandedRow.fontSize, '12.5px')
    assert.equal(metrics.expandedRow.lineHeight, '18.5px')
    assert.equal(metrics.expandedRow.fontWeight, '400')
    assert.equal(metrics.expandedRow.textRendering, 'optimizelegibility')
    assert.equal(metrics.expandedTarget.fontSize, '12px')
    assert.equal(metrics.expandedTarget.lineHeight, '17.5px')
    assert.equal(metrics.expandedTarget.fontWeight, '400')

    const sizes = [
      px(metrics.body.fontSize),
      px(metrics.summary.fontSize),
      px(metrics.previewThought.fontSize),
      px(metrics.previewCommand.fontSize)
    ]
    assert.ok(sizes.every((size, index) => index === 0 || sizes[index - 1] > size))
    assert.equal(px(metrics.previewThought.fontSize) - px(metrics.previewCommand.fontSize), 0.5)
    assert.ok(
      contrast(metrics.body.color, metrics.canvas, metrics.canvas) >= 7,
      `${mode} body contrast`
    )
    assert.ok(contrast(metrics.summary.color, metrics.canvas, metrics.canvas) >= 4.5)
    assert.ok(
      contrast(metrics.inlineCode.color, metrics.inlineCode.backgroundColor, metrics.canvas) >= 4.5
    )
    if (mode === 'light') {
      const [r, g, b] = parseColor(metrics.body.color).channels
      assert.ok(r > g && g > b, `light body should be warm charcoal, got ${metrics.body.color}`)
    }
  }

  await render(
    page,
    'native-chat/messages/reasoning/NativeChatTurnActivityLine:interactive',
    'light'
  )
  const thinking = await page.evaluate(() => {
    const row = document.querySelector('[data-native-chat-activity-summary="thinking"]')
    if (!row) {
      throw new Error('Missing thinking summary row')
    }
    const label = row.querySelector('[id]')
    const rowStyle = getComputedStyle(row)
    const labelStyle = label ? getComputedStyle(label) : rowStyle
    return {
      rowFontSize: rowStyle.fontSize,
      rowLineHeight: rowStyle.lineHeight,
      rowFontWeight: rowStyle.fontWeight,
      rowLetterSpacing: rowStyle.letterSpacing,
      labelFontSize: labelStyle.fontSize,
      labelFontWeight: labelStyle.fontWeight
    }
  })
  console.log('== thinking summary ==')
  console.log(thinking)
  assert.equal(thinking.rowFontSize, '13px')
  assert.equal(thinking.rowLineHeight, '19px')
  assert.equal(thinking.rowFontWeight, '400')
  assertClose(px(thinking.rowLetterSpacing), -0.065, 'thinking summary tracking')
  assert.equal(thinking.labelFontSize, '13px')
  assert.equal(thinking.labelFontWeight, '400')

  await render(page, 'native-chat/tools/runs/ActivityPreview:antigravityClassic', 'light')
  const classic = await page.evaluate(() => ({
    classicHeader: Boolean(document.querySelector('[data-antigravity-tool-run="true"]')),
    fusedPreview: Boolean(document.querySelector('[data-native-chat-activity-preview]'))
  }))
  console.log('== Antigravity classic ==')
  console.log(classic)
  assert.equal(classic.classicHeader, true)
  assert.equal(classic.fusedPreview, false)
} finally {
  await browser?.close()
  await stopFixtureServer()
}
