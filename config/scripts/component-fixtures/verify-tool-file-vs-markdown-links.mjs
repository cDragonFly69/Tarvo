import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-17-tool-file-muted-vs-markdown-blue'
const muted = { light: 'rgb(105, 105, 105)', dark: 'rgb(161, 161, 170)' }
const foreground = { light: 'rgb(10, 10, 10)', dark: 'rgb(242, 242, 247)' }
const deepBlue = { light: 'rgb(29, 78, 216)', dark: 'rgb(96, 165, 250)' }
const transparent = 'rgba(0, 0, 0, 0)'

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
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: 2
  })
  page.on('pageerror', (error) => console.error('pageerror', error.message))
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const mode of ['light', 'dark']) {
    await page.evaluate(
      (theme) =>
        window.__tavroComponentFixtureHost.render(
          'native-chat/tools/lines/NativeChatToolFileTarget:toolVsMarkdown',
          theme
        ),
      mode
    )
    await page.waitForFunction(
      () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
      undefined,
      { timeout: 60000 }
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError),
      undefined
    )
    const frame = page.locator('#component-fixture-frame')
    await page.mouse.move(880, 580)
    await frame.screenshot({ path: `${outDir}/${mode}.png` })

    console.log(`== ${mode} tool rows ==`)
    const toolLinks = frame.locator(
      '[data-fixture-tool-row] [role="link"][data-native-chat-file-link]'
    )
    assert.equal(await toolLinks.count(), 2)
    for (const toolLink of await toolLinks.all()) {
      for (const hover of [false, true]) {
        await (hover ? toolLink.hover() : page.mouse.move(880, 580))
        await page.waitForTimeout(200)
        const result = await toolLink.evaluate((link) => {
          const shell = link.parentElement
          const icon = shell?.querySelector('svg')
          const style = getComputedStyle(link)
          return {
            text: link.textContent,
            color: style.color,
            decoration: style.textDecorationLine,
            background: style.backgroundColor,
            borderWidth: style.borderTopWidth,
            shellBackground: shell ? getComputedStyle(shell).backgroundColor : null,
            shellBorderWidth: shell ? getComputedStyle(shell).borderTopWidth : null,
            shellBoxShadow: shell ? getComputedStyle(shell).boxShadow : null,
            shellPaddingInline: shell ? getComputedStyle(shell).paddingLeft : null,
            iconColor: icon ? getComputedStyle(icon).color : null
          }
        })
        console.log(mode, hover ? 'hover' : 'rest', result)
        assert.equal(result.decoration, 'none')
        assert.equal(result.background, transparent)
        assert.equal(result.borderWidth, '0px')
        assert.equal(result.shellBackground, transparent)
        assert.equal(result.shellBorderWidth, '0px')
        assert.equal(result.shellPaddingInline, '0px')
        assert.equal(result.shellBoxShadow, 'none')
        assert.equal(result.iconColor, hover ? foreground[mode] : muted[mode])
        assert.equal(result.color, hover ? foreground[mode] : muted[mode])
        assert.notEqual(result.color, deepBlue[mode])
      }
    }

    console.log(`== ${mode} markdown links ==`)
    const markdownLinks = frame.locator('a[data-native-chat-file-link]')
    assert.equal(await markdownLinks.count(), 2)
    for (const anchor of await markdownLinks.all()) {
      for (const hover of [false, true]) {
        await (hover ? anchor.hover() : page.mouse.move(880, 580))
        await page.waitForTimeout(200)
        const result = await anchor.evaluate((link) => {
          const target = link.querySelector('code') ?? link
          return {
            text: link.textContent,
            href: link.getAttribute('href'),
            color: getComputedStyle(link).color,
            decoration: getComputedStyle(target).textDecorationLine
          }
        })
        console.log(mode, hover ? 'hover' : 'rest', result)
        assert.equal(result.decoration, 'none')
        if (!hover) {
          assert.equal(result.color, deepBlue[mode])
        } else {
          assert.notEqual(result.color, muted[mode])
        }
      }
    }
    const webLink = frame.locator('a', { hasText: '开发文档' })
    const webStyle = await webLink.evaluate((element) => ({
      decoration: getComputedStyle(element).textDecorationLine,
      color: getComputedStyle(element).color
    }))
    console.log(mode, 'web link', webStyle)
    assert.equal(webStyle.decoration, 'underline')
    assert.notEqual(webStyle.color, deepBlue[mode])
  }
} finally {
  await browser?.close()
  await stopFixtureServer()
}
