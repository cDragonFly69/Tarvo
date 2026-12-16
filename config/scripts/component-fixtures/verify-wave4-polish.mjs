import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-16-wave4-gemini-composer-floating-polish'
const composerPrefix = 'native-chat/composer/controls/NativeChatComposerLayout'
const floatingPrefix = 'floating-terminal/trigger/FloatingTerminalToggleButton'
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const results = { composer: [], floating: [], statusBar: [] }
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const render = async (id, theme) => {
    await page.evaluate(
      ([fixtureId, mode]) => window.__tavroComponentFixtureHost.render(fixtureId, mode),
      [id, theme]
    )
    await page.waitForFunction(
      () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState ?? ''),
      undefined,
      { timeout: 60000 }
    )
  }
  for (const theme of ['light', 'dark']) {
    for (const surface of ['zhClosed', 'zhOpen', 'zhNarrow']) {
      await render(`${composerPrefix}:${surface}`, theme)
      const metrics = await page.evaluate(() => {
        const round = (value) => Math.round(value * 100) / 100
        const frame = document.getElementById('component-fixture-frame')
        const footer = frame.querySelector('[data-composer-workspace-footer]')
        const gutter = frame.querySelector('.native-chat-composer-gutter')
        const card = frame.querySelector('[data-native-chat-dock-pinned]')
        const host = frame.querySelector('[data-composer-field]')
        const attach = frame.querySelector('[data-composer-control="attach"]')
        const permissionControl = frame.querySelector('[data-composer-control="permissions"]')
        const translationControl = frame.querySelector('[data-composer-control="translation"]')
        const modelControl = frame.querySelector('[data-composer-control="model"]')
        const dictationControl = frame.querySelector('[data-composer-control="dictation"]')
        const permission = permissionControl.querySelector('button')
        const translation = translationControl.querySelector('button')
        const model = modelControl.querySelector('button')
        const leading = attach.parentElement
        const trailing = modelControl.parentElement
        const frameBox = frame.getBoundingClientRect()
        const footerBox = footer.getBoundingClientRect()
        const gutterBox = gutter.getBoundingClientRect()
        const cardBox = card.getBoundingClientRect()
        const style = getComputedStyle(footer)
        let ancestorClip = null
        for (
          let node = footer.parentElement;
          node && node !== frame && node !== document.body;
          node = node.parentElement
        ) {
          const overflow = getComputedStyle(node).overflowY
          if (
            ['hidden', 'clip', 'scroll', 'auto'].includes(overflow) &&
            node.getBoundingClientRect().bottom < footerBox.bottom - 0.6
          ) {
            ancestorClip = `${node.tagName.toLowerCase()}:${overflow}`
            break
          }
        }
        const footerLabels = [...footer.querySelectorAll('span,button')]
          .filter((node) => node.textContent?.trim())
          .map((node) => ({
            text: node.textContent.trim(),
            box: node.getBoundingClientRect(),
            clipped:
              node.scrollHeight > node.clientHeight + 1 &&
              node.className.includes('overflow-x-clip')
          }))
          .filter(({ box }) => box.height > 0)
        const footerTextOutside = footerLabels.some(
          ({ box }) => box.top < footerBox.top - 0.6 || box.bottom > footerBox.bottom + 0.6
        )
        const footerControlTaller = footerLabels.some(
          ({ box }) => box.height > footerBox.height + 0.6
        )
        const footerClipped = footerLabels.some(({ clipped }) => clipped)
        const body = modelControl.querySelector('[data-model-trigger-body]')
        const name = modelControl.querySelector('[data-model-trigger-name]')
        const effort = modelControl.querySelector('[data-model-trigger-effort]')
        const chevron = modelControl.querySelector('[data-model-trigger-chevron]')
        const modelBox = model.getBoundingClientRect()
        const bodyBox = body.getBoundingClientRect()
        const center = (box) => box.top + box.height / 2
        const within = (box, outer) =>
          box.top >= outer.top - 0.6 && box.bottom <= outer.bottom + 0.6
        const nameBox = name.getBoundingClientRect()
        const effortBox = effort.getBoundingClientRect()
        const chevronBox = chevron.getBoundingClientRect()
        return {
          error: document.documentElement.dataset.fixtureError ?? null,
          footer: {
            topGapFromCard: round(footerBox.top - cardBox.bottom),
            height: round(footerBox.height),
            paddingTop: round(Number.parseFloat(style.paddingTop)),
            paddingBottom: round(Number.parseFloat(style.paddingBottom)),
            bottomGapToGutter: round(gutterBox.bottom - footerBox.bottom),
            bottomWithinGutter: footerBox.bottom <= gutterBox.bottom + 0.6,
            bottomWithinFrame: footerBox.bottom <= frameBox.bottom + 0.6,
            bottomWithinViewport: footerBox.bottom <= window.innerHeight + 0.6,
            overflowY: style.overflowY,
            ancestorClip,
            scrollWidth: footer.scrollWidth,
            clientWidth: footer.clientWidth,
            textOutside: footerTextOutside,
            controlTaller: footerControlTaller,
            textClipped: footerClipped
          },
          order: {
            leading: [...leading.querySelectorAll(':scope > [data-composer-control]')].map(
              (node) => node.dataset.composerControl
            ),
            trailing: [...trailing.querySelectorAll(':scope > [data-composer-control]')].map(
              (node) => node.dataset.composerControl
            ),
            modelInLeading: leading.contains(modelControl),
            permissionsInTrailing: trailing.contains(permissionControl),
            translationInTrailing: trailing.contains(translationControl),
            permissionsAfterAttach: attach.nextElementSibling === permissionControl,
            translationAfterPermissions:
              permissionControl.nextElementSibling === translationControl,
            modelFirstTrailing:
              trailing.querySelector(':scope > [data-composer-control]') === modelControl,
            dictationAfterModel:
              [...trailing.querySelectorAll(':scope > [data-composer-control]')].indexOf(
                dictationControl
              ) >
              [...trailing.querySelectorAll(':scope > [data-composer-control]')].indexOf(
                modelControl
              )
          },
          modelClip: {
            buttonHeight: round(modelBox.height),
            bodyScrollHeight: body.scrollHeight,
            bodyClientHeight: body.clientHeight,
            name: name.textContent ?? '',
            effort: effort.textContent ?? '',
            bodyWidth: round(bodyBox.width),
            buttonWidth: round(modelBox.width),
            nameClientWidth: name.clientWidth,
            nameScrollWidth: name.scrollWidth,
            effortClientWidth: effort.clientWidth,
            effortScrollWidth: effort.scrollWidth,
            nameFontSize: round(Number.parseFloat(getComputedStyle(name).fontSize)),
            nameLineHeight: round(Number.parseFloat(getComputedStyle(name).lineHeight)),
            effortFontSize: round(Number.parseFloat(getComputedStyle(effort).fontSize)),
            effortLineHeight: round(Number.parseFloat(getComputedStyle(effort).lineHeight)),
            nameWithinButton: within(nameBox, modelBox),
            effortWithinButton: within(effortBox, modelBox),
            chevronWithinButton: within(chevronBox, modelBox),
            nameWithinBody: within(nameBox, bodyBox),
            effortWithinBody: within(effortBox, bodyBox),
            chevronWithinBody: within(chevronBox, bodyBox),
            nameCentered: Math.abs(center(nameBox) - center(modelBox)) <= 1.5,
            effortCentered: Math.abs(center(effortBox) - center(modelBox)) <= 1.5,
            chevronCentered: Math.abs(center(chevronBox) - center(modelBox)) <= 1.5,
            nameVerticallyClipped: name.scrollHeight > name.clientHeight + 1,
            effortVerticallyClipped: effort.scrollHeight > effort.clientHeight + 1,
            nameHorizontallyClipped: name.scrollWidth > name.clientWidth + 1,
            effortHorizontallyClipped: effort.scrollWidth > effort.clientWidth + 1
          },
          translation: {
            width: round(translation.getBoundingClientRect().width),
            text: translation.textContent ?? '',
            pressed: translation.getAttribute('aria-pressed'),
            color: getComputedStyle(translation).color,
            active: translation.dataset.active ?? null
          },
          permission: {
            width: round(permission.getBoundingClientRect().width),
            height: round(permission.getBoundingClientRect().height),
            text: permission.textContent ?? '',
            svgCount: permission.querySelectorAll('svg').length,
            background: getComputedStyle(permission).backgroundColor,
            borderTopWidth: getComputedStyle(permission).borderTopWidth
          },
          overflow: {
            hostScrollWidth: host.scrollWidth,
            hostClientWidth: host.clientWidth,
            compact: Boolean(host.querySelector('[data-compact="true"]')),
            squeeze: Boolean(host.querySelector('[data-squeeze="true"]')),
            modelButtonWidth: round(modelBox.width),
            trailingWidth: round(trailing.getBoundingClientRect().width),
            leadingWidth: round(leading.getBoundingClientRect().width)
          }
        }
      })
      assert.equal(metrics.error, null)
      assert.equal(metrics.footer.topGapFromCard, 4)
      assert.equal(metrics.footer.bottomGapToGutter, 4)
      assert.ok(metrics.footer.height >= 21.4 && metrics.footer.height <= 24.6)
      assert.ok(metrics.footer.paddingTop <= 0.6)
      assert.ok(metrics.footer.paddingBottom <= 0.6)
      assert.equal(metrics.footer.bottomWithinGutter, true)
      assert.equal(metrics.footer.bottomWithinFrame, true)
      assert.equal(metrics.footer.bottomWithinViewport, true)
      assert.equal(metrics.footer.ancestorClip, null)
      assert.notEqual(metrics.footer.overflowY, 'hidden')
      assert.notEqual(metrics.footer.overflowY, 'clip')
      assert.equal(metrics.footer.textOutside, false)
      assert.equal(metrics.footer.controlTaller, false)
      assert.equal(metrics.footer.textClipped, false)
      assert.ok(metrics.footer.scrollWidth <= metrics.footer.clientWidth + 1)
      assert.equal(metrics.order.permissionsAfterAttach, true)
      assert.equal(metrics.order.translationAfterPermissions, true)
      assert.equal(metrics.order.modelInLeading, false)
      assert.equal(metrics.order.permissionsInTrailing, false)
      assert.equal(metrics.order.translationInTrailing, false)
      assert.equal(metrics.order.modelFirstTrailing, true)
      assert.equal(metrics.order.dictationAfterModel, true)
      assert.equal(metrics.order.leading[0], 'attach')
      assert.equal(metrics.order.leading[1], 'permissions')
      assert.equal(metrics.order.leading[2], 'translation')
      assert.equal(metrics.modelClip.buttonHeight, 30)
      assert.equal(
        metrics.modelClip.bodyScrollHeight <= metrics.modelClip.bodyClientHeight + 1,
        true
      )
      assert.equal(metrics.modelClip.name, 'gemini-4-neon')
      assert.equal(metrics.modelClip.effort, 'Medium')
      assert.ok(metrics.modelClip.nameLineHeight >= metrics.modelClip.nameFontSize * 1.2)
      assert.ok(metrics.modelClip.effortLineHeight >= metrics.modelClip.effortFontSize * 1.2)
      for (const key of [
        'nameWithinButton',
        'effortWithinButton',
        'chevronWithinButton',
        'nameWithinBody',
        'effortWithinBody',
        'chevronWithinBody',
        'nameCentered',
        'effortCentered',
        'chevronCentered'
      ]) {
        assert.equal(metrics.modelClip[key], true, `${surface} ${theme} modelClip.${key}`)
      }
      assert.equal(metrics.modelClip.nameVerticallyClipped, false)
      assert.equal(metrics.modelClip.effortVerticallyClipped, false)
      assert.equal(metrics.modelClip.effortHorizontallyClipped, false)
      if (!metrics.overflow.compact) {
        assert.equal(metrics.modelClip.nameHorizontallyClipped, false)
      }
      assert.equal(metrics.translation.width, 30)
      assert.equal(metrics.translation.text, '')
      assert.equal(metrics.permission.width, 30)
      assert.equal(metrics.permission.height, 30)
      assert.equal(metrics.permission.text, '')
      assert.equal(metrics.permission.svgCount, 1)
      assert.equal(metrics.permission.background, 'rgba(0, 0, 0, 0)')
      assert.equal(metrics.permission.borderTopWidth, '0px')
      assert.ok(metrics.overflow.hostScrollWidth <= metrics.overflow.hostClientWidth + 1)
      results.composer.push({ theme, surface, ...metrics })
    }
    const closed = results.composer.find((row) => row.theme === theme && row.surface === 'zhClosed')
    const open = results.composer.find((row) => row.theme === theme && row.surface === 'zhOpen')
    assert.equal(open.translation.width, closed.translation.width)
    assert.equal(open.translation.pressed, 'true')
    assert.notEqual(open.translation.color, closed.translation.color)
    assert.equal(
      results.composer.find((row) => row.theme === theme && row.surface === 'zhNarrow').overflow
        .compact,
      true
    )

    for (const surface of ['defaultCorner', 'openCorner']) {
      await render(`${floatingPrefix}:${surface}`, theme)
      const metrics = await page.evaluate(() => {
        const round = (value) => Math.round(value * 100) / 100
        const wrapper = document.querySelector('[data-floating-terminal-toggle].fixed')
        const button = wrapper?.querySelector('button')
        const rect = button.getBoundingClientRect()
        return {
          error: document.documentElement.dataset.fixtureError ?? null,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          rect: {
            left: round(rect.left),
            top: round(rect.top),
            right: round(rect.right),
            bottom: round(rect.bottom),
            width: round(rect.width),
            height: round(rect.height)
          },
          rightGap: round(window.innerWidth - rect.right),
          bottomGap: round(window.innerHeight - rect.bottom),
          wrapperInline: { left: wrapper?.style.left, top: wrapper?.style.top }
        }
      })
      assert.equal(metrics.error, null)
      assert.equal(metrics.rect.width, 40)
      assert.equal(metrics.rect.height, 40)
      assert.ok(metrics.rightGap >= 6 && metrics.rightGap <= 8, `rightGap ${metrics.rightGap}`)
      assert.ok(metrics.bottomGap >= 4 && metrics.bottomGap <= 6, `bottomGap ${metrics.bottomGap}`)
      assert.ok(metrics.rect.left >= 0 && metrics.rect.top >= 0)
      assert.ok(metrics.rect.right <= metrics.viewport.width)
      assert.ok(metrics.rect.bottom <= metrics.viewport.height)
      results.floating.push({ theme, surface, ...metrics })
    }

    await render('status-bar/BottomBarHarmony:floatingDock', theme)
    const metrics = await page.evaluate(() => {
      const round = (value) => Math.round(value * 100) / 100
      const wrapper = document.querySelector('[data-floating-terminal-toggle].fixed')
      const button = wrapper?.querySelector('button')
      const buttonRect = button.getBoundingClientRect()
      const bar = document.querySelector('[data-tavro-status-bar]')
      const barRect = bar.getBoundingClientRect()
      const barStyle = getComputedStyle(bar)
      const scroller = bar.querySelector('.overflow-x-auto')
      const scrollerRect = scroller.getBoundingClientRect()
      const intersects = (a, b) =>
        a.left < b.right - 0.5 &&
        a.right > b.left + 0.5 &&
        a.top < b.bottom - 0.5 &&
        a.bottom > b.top + 0.5
      const controls = [
        ...bar.querySelectorAll('button, a, [role="button"], input, select')
      ].filter((node) => {
        const box = node.getBoundingClientRect()
        return box.width > 2 && box.height > 2
      })
      const overlaps = controls.filter((node) =>
        intersects(node.getBoundingClientRect(), buttonRect)
      )
      return {
        error: document.documentElement.dataset.fixtureError ?? null,
        button: {
          left: round(buttonRect.left),
          top: round(buttonRect.top),
          right: round(buttonRect.right),
          bottom: round(buttonRect.bottom),
          rightGap: round(window.innerWidth - buttonRect.right),
          bottomGap: round(window.innerHeight - buttonRect.bottom)
        },
        statusBar: {
          left: round(barRect.left),
          top: round(barRect.top),
          right: round(barRect.right),
          bottom: round(barRect.bottom),
          paddingRight: round(Number.parseFloat(barStyle.paddingRight)),
          scrollerRight: round(scrollerRect.right),
          controlCount: controls.length,
          overlappingControls: overlaps.map(
            (node) => node.textContent?.trim() || node.getAttribute('aria-label')
          )
        }
      }
    })
    assert.equal(metrics.error, null)
    assert.ok(metrics.button.rightGap >= 6 && metrics.button.rightGap <= 8)
    assert.ok(metrics.button.bottomGap >= 4 && metrics.button.bottomGap <= 6)
    assert.equal(metrics.statusBar.paddingRight, 56)
    assert.ok(metrics.statusBar.scrollerRight <= metrics.button.left + 0.5)
    assert.equal(metrics.statusBar.overlappingControls.length, 0)
    results.statusBar.push({ theme, ...metrics })
  }
  await mkdir(outDir, { recursive: true })
  await writeFile(
    `${outDir}/geometry.json`,
    `${JSON.stringify({ viewport: { width: 1280, height: 900 }, results }, null, 2)}\n`
  )
  console.log(
    'wave4 geometry passed: 6 composer runs, 4 floating runs, 2 status-bar dock runs (zero overlap, compact footer, zero model clipping)'
  )
} finally {
  await browser.close()
  await stopFixtureServer()
}
