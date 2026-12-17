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
          return { fontSize: style.fontSize, fontWeight: style.fontWeight }
        })
      const previewRows = document.querySelector('.native-chat-activity-preview-rows')
      assertExists(previewRows, '.native-chat-activity-preview-rows')
      return {
        canvas,
        summaryTextNodes,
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
    assert.equal(metrics.strong.fontWeight, '700')

    assert.equal(metrics.inlineCode.fontSize, '12px')
    assert.equal(metrics.inlineCode.fontWeight, '400')
    assert.equal(metrics.inlineCode.borderTopWidth, '1px')
    assert.match(metrics.inlineCode.borderTopColor, /rgba?\([^)]*,\s*0\)|transparent/)
    assert.equal(metrics.inlineCode.borderRadius, '4px')
    assert.equal(metrics.inlineCode.padding, '1.2px 4.2px')
    assert.ok(
      metrics.inlineCode.height < metrics.listItemHeight,
      'inline code chip must not stretch the prose line box'
    )

    assert.equal(metrics.summary.fontSize, '13px')
    assert.equal(metrics.summary.fontWeight, '400')
    assert.deepEqual(
      new Set(metrics.summaryTextNodes.map((entry) => `${entry.fontSize}/${entry.fontWeight}`)),
      new Set(['13px/400'])
    )
    assert.equal(metrics.previewRowsMaxHeight, '62px')

    assert.equal(metrics.previewThought.fontSize, '12px')
    assert.equal(metrics.previewThought.lineHeight, '18px')
    assert.equal(metrics.previewThought.fontWeight, '400')
    assert.equal(metrics.previewCommand.fontSize, '11.5px')
    assert.equal(metrics.previewCommand.fontWeight, '400')
    assert.equal(metrics.previewRead.fontSize, '12px')
    assert.equal(metrics.previewRead.fontWeight, '400')

    assert.equal(metrics.expandedRow.fontSize, '12px')
    assert.equal(metrics.expandedRow.lineHeight, '18px')
    assert.equal(metrics.expandedRow.fontWeight, '400')
    assert.equal(metrics.expandedTarget.fontSize, '11.5px')
    assert.equal(metrics.expandedTarget.fontWeight, '400')

    const sizes = [
      px(metrics.body.fontSize),
      px(metrics.summary.fontSize),
      px(metrics.previewThought.fontSize),
      px(metrics.previewCommand.fontSize)
    ]
    assert.ok(sizes.every((size, index) => index === 0 || sizes[index - 1] > size))
    assert.ok(contrast(metrics.body.color, metrics.canvas, metrics.canvas) >= 7)
    assert.ok(contrast(metrics.summary.color, metrics.canvas, metrics.canvas) >= 4.5)
    assert.ok(
      contrast(metrics.inlineCode.color, metrics.inlineCode.backgroundColor, metrics.canvas) >= 4.5
    )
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
      rowFontWeight: rowStyle.fontWeight,
      labelFontSize: labelStyle.fontSize,
      labelFontWeight: labelStyle.fontWeight
    }
  })
  console.log('== thinking summary ==')
  console.log(thinking)
  assert.equal(thinking.rowFontSize, '13px')
  assert.equal(thinking.rowFontWeight, '400')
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
