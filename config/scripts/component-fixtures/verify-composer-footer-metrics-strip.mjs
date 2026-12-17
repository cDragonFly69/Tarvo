import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const dir = 'docs/reports/assets/2026-12-17-fix-composer-footer-metrics-strip'
const viewport = { width: 1320, height: 760 }
const fixturePrefix = 'native-chat/composer/controls/NativeChatComposerWorkspace'
const results = []
await mkdir(dir, { recursive: true })
const { url } = await ensureFixtureServer()
let browser
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (/Maximum update depth|#185|getSnapshot should be cached/.test(message.text())) {
        errors.push(message.text())
      }
    })
    await page.goto(`${url}/fixtures.html?worker=1`)
    await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
      timeout: 60000
    })
    for (const [name, fixture, expected] of [
      [
        'git',
        'dragonflyMachine',
        {
          machine: 'DragonFly的MacBook Pro',
          name: 'Tavro',
          title: '/preview/Tavro · main',
          tooltipPath: '/preview/Tavro',
          tooltipBranch: 'main'
        }
      ],
      [
        'folder',
        'dragonflyFolder',
        {
          machine: 'DragonFly的MacBook Pro',
          name: 'notes',
          title: '/preview/notes',
          tooltipPath: '/preview/notes',
          tooltipBranch: null
        }
      ],
      [
        'narrow',
        'dragonflyNarrow',
        {
          machine: 'DragonFly的MacBook Pro',
          name: 'Tavro',
          title: '/preview/Tavro · main',
          tooltipPath: '/preview/Tavro',
          tooltipBranch: 'main',
          truncatesMachine: true
        }
      ]
    ]) {
      await page.evaluate(
        ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
        [`${fixturePrefix}:${fixture}`, theme]
      )
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState ?? ''),
        undefined,
        { timeout: 60000 }
      )
      assert.equal(
        await page.evaluate(() => document.documentElement.dataset.fixtureError),
        undefined
      )
      await page.evaluate(() => document.fonts.ready)
      const frame = page.locator('#component-fixture-frame')
      if (name === 'git') {
        await frame.screenshot({
          path: `${dir}/${theme}.png`,
          animations: 'disabled'
        })
      }
      const metrics = await page.evaluate(
        ({ expected }) => {
          const round = (value) => Math.round(value * 100) / 100
          const element = document.getElementById('component-fixture-frame')
          const footer = element.querySelector('[data-composer-workspace-footer]')
          const machine = footer.querySelector('[data-composer-machine]')
          const machineLabel = [...machine.querySelectorAll('span')].find(
            (span) => span.textContent?.trim() === expected.machine
          )
          const identities = [...footer.querySelectorAll('[data-project-folder-indicator]')]
          const identity = identities[0]
          const identityLabel = identity?.querySelector('span')
          const footerBox = footer.getBoundingClientRect()
          const identityBox = identity?.getBoundingClientRect()
          return {
            footer: {
              height: round(footerBox.height),
              scrollWidth: footer.scrollWidth,
              clientWidth: footer.clientWidth,
              overflowY: getComputedStyle(footer).overflowY,
              styleHeight: getComputedStyle(footer).height,
              minHeight: round(Number.parseFloat(getComputedStyle(footer).minHeight)),
              lineHeight: getComputedStyle(footer).lineHeight,
              fontSize: getComputedStyle(footer).fontSize,
              spacing: getComputedStyle(footer).getPropertyValue('--spacing'),
              dpr: window.devicePixelRatio,
              bodyZoom: getComputedStyle(document.body).zoom,
              hasRowClass: footer.classList.contains('workspace-bottom-row'),
              paddingTop: round(Number.parseFloat(getComputedStyle(footer).paddingTop)),
              paddingBottom: round(Number.parseFloat(getComputedStyle(footer).paddingBottom))
            },
            machine: {
              text: machineLabel?.textContent ?? null,
              title: machineLabel?.getAttribute('title') ?? null,
              scrollWidth: machineLabel?.scrollWidth ?? null,
              clientWidth: machineLabel?.clientWidth ?? null,
              withinFooter:
                Boolean(machineLabel) &&
                machineLabel.getBoundingClientRect().top >= footerBox.top - 0.6 &&
                machineLabel.getBoundingClientRect().bottom <= footerBox.bottom + 0.6
            },
            identity: {
              count: identities.length,
              text: identityLabel?.textContent ?? null,
              title: identity?.getAttribute('title') ?? null,
              branchButtonPresent: Boolean(footer.querySelector('[aria-label^="Switch branch:"]')),
              withinFooter: Boolean(identityBox) && identityBox.right <= footerBox.right + 1
            },
            labels: [...footer.querySelectorAll('span,button')]
              .map((node) => node.textContent?.trim())
              .filter(Boolean)
          }
        },
        { expected }
      )
      const identityLocator = page.locator('[data-project-folder-indicator]')
      await identityLocator.hover()
      await page.locator('[data-slot="tooltip-content"]').waitFor({ timeout: 8000 })
      const tooltip = await page.locator('[data-slot="tooltip-content"]').textContent()
      if (name === 'git') {
        await page.locator('[data-slot="tooltip-content"]').waitFor({ state: 'visible' })
        const clip = await page.evaluate(() => {
          const frameBox = document
            .getElementById('component-fixture-frame')
            .getBoundingClientRect()
          const tooltipBox = document
            .querySelector('[data-slot="tooltip-content"]')
            .getBoundingClientRect()
          const left = Math.max(0, Math.min(frameBox.left, tooltipBox.left) - 8)
          const top = Math.max(0, Math.min(frameBox.top, tooltipBox.top) - 8)
          const right = Math.max(frameBox.right, tooltipBox.right) + 8
          const bottom = Math.max(frameBox.bottom, tooltipBox.bottom) + 8
          return { x: left, y: top, width: right - left, height: bottom - top }
        })
        await page.screenshot({
          path: `${dir}/${theme}-hover.png`,
          clip,
          animations: 'disabled'
        })
      }
      assert.ok(Math.abs(metrics.footer.height - metrics.footer.minHeight) <= 0.6)
      assert.equal(metrics.footer.hasRowClass, true)
      assert.equal(metrics.footer.paddingTop, 0)
      assert.equal(metrics.footer.paddingBottom, 0)
      assert.ok(metrics.footer.scrollWidth <= metrics.footer.clientWidth + 1)
      assert.notEqual(metrics.footer.overflowY, 'hidden')
      assert.notEqual(metrics.footer.overflowY, 'clip')
      assert.equal(metrics.machine.text, expected.machine)
      assert.equal(metrics.machine.title, expected.machine)
      if (expected.truncatesMachine) {
        assert.ok(metrics.machine.scrollWidth > metrics.machine.clientWidth)
      } else {
        assert.ok(metrics.machine.scrollWidth <= metrics.machine.clientWidth)
      }
      assert.equal(metrics.machine.withinFooter, true)
      assert.equal(metrics.identity.count, 1)
      assert.equal(metrics.identity.text, expected.name)
      assert.equal(metrics.identity.title, expected.title)
      assert.equal(metrics.identity.branchButtonPresent, false)
      assert.equal(metrics.identity.withinFooter, true)
      assert.equal(metrics.labels.includes(expected.name), true)
      assert.equal(metrics.labels.includes('main'), false)
      assert.ok(tooltip?.includes(expected.tooltipPath))
      if (expected.tooltipBranch) {
        assert.ok(tooltip?.includes(expected.tooltipBranch))
      } else {
        assert.equal(tooltip?.includes('main'), false)
      }
      assert.deepEqual(errors, [])
      results.push({ theme, surface: name, ...metrics, tooltip })
    }
    await page.close()
  }
  await writeFile(`${dir}/geometry.json`, `${JSON.stringify({ viewport, results }, null, 2)}\n`)
  console.log(
    'passed: full machine name without ellipsis, one workspace identity, hover tooltip shows path and branch'
  )
} finally {
  await browser?.close()
  await stopFixtureServer()
}
