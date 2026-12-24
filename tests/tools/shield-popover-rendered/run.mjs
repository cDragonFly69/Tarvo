import { _electron as electron, expect } from '@stablyai/playwright-test'
import { build as buildMain } from 'esbuild'
import { build as buildRenderer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
if (process.env.TAVRO_BACKGROUND_LAUNCH !== '1') {
  throw new Error('Requires TAVRO_BACKGROUND_LAUNCH=1')
}
const root = fileURLToPath(new URL('../../../', import.meta.url))
const parent = path.join(root, '.bench-fixtures')
mkdirSync(parent, { recursive: true })
const output = mkdtempSync(path.join(parent, 'shield-popover-'))
const evidenceDir = path.join(root, 'docs/reports/assets/fix-isolation-setup-trigger')
mkdirSync(evidenceDir, { recursive: true })
const main = path.join(output, 'main.cjs')
await buildMain({
  entryPoints: [path.join(root, 'tests/tools/benchmarks/spinner-rendering/main.ts')],
  outfile: main,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron']
})
await buildRenderer({
  configFile: false,
  root: import.meta.dirname,
  base: './',
  logLevel: 'silent',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'shield-store-shim',
      enforce: 'pre',
      resolveId(source) {
        if (source === '@/store/index' || source === '@/store') {
          return path.join(import.meta.dirname, 'store-shim.ts')
        }
        return null
      }
    }
  ],
  resolve: { alias: { '@': path.join(root, 'src/renderer/src') } },
  build: { outDir: path.join(output, 'renderer'), emptyOutDir: true }
})
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...env } = process.env
const app = await electron.launch({
  args: ['--no-sandbox', main],
  env: { ...env, TAVRO_BACKGROUND_LAUNCH: '1' }
})
const report = {
  scope:
    'Production TavroShieldChip with guidance popover in hidden Electron/CDP — close button, outside click, Esc, chip toggle',
  assertions: {}
}
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error)
  })
  await page.goto(pathToFileURL(path.join(output, 'renderer/index.html')).href)
  const chip = page.getByTestId('tavro-shield-chip')
  await expect(chip).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  const shot = async (name) => {
    await page.evaluate(async () => {
      await Promise.all(
        document
          .getAnimations()
          .map((animation) =>
            Promise.race([
              animation.finished.catch(() => {}),
              new Promise((resolve) => setTimeout(resolve, 400))
            ])
          )
      )
    })
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(output, name), Buffer.from(data, 'base64'))
    copyFileSync(path.join(output, name), path.join(evidenceDir, name))
  }

  // 1) Click chip → guidance popover; × button is visible and meets the 28px hit target.
  await chip.click()
  const guide = page.getByTestId('tavro-shield-guide')
  await expect(guide).toBeVisible()
  await expect(page.getByTestId('shield-guide-status')).toBeVisible()
  const setupButton = page.getByTestId('shield-guide-vm-setup-btn')
  await expect(setupButton).toBeVisible()
  await expect(setupButton).toContainText('一键配置隔离环境')
  await shot('04-guide-one-click-setup.png')
  const tone = await chip.getAttribute('data-shield-tone')
  report.assertions.chipToneAfterClick = tone
  report.assertions.sidebarOpenedBeforeCta = await page.getByTestId('fixture-state').innerText()
  report.assertions.popoverVisible = await guide.isVisible()
  report.assertions.sidebarStillClosed = await page.getByTestId('fixture-state').isVisible()
  expect(['protected', 'stale', 'blocked']).toContain(tone)
  const closeButton = page.getByTestId('shield-guide-close-btn')
  await expect(closeButton).toBeVisible()
  expect(await closeButton.getAttribute('aria-label')).toBe('关闭')
  expect(await closeButton.getAttribute('title')).toBe('关闭')
  const box = await closeButton.boundingBox()
  report.assertions.closeButtonBox = box
  expect(box.width).toBeGreaterThanOrEqual(28)
  expect(box.height).toBeGreaterThanOrEqual(28)
  const guideBox = await guide.boundingBox()
  report.assertions.closeButtonInsideGuide =
    box.x + box.width <= guideBox.x + guideBox.width + 0.5 &&
    box.y >= guideBox.y - 0.5 &&
    box.y + box.height <= guideBox.y + guideBox.height + 0.5
  expect(report.assertions.closeButtonInsideGuide).toBe(true)
  await shot('01-shield-popover-close-button.png')

  // 2) Click × → popover is gone, no leftover overlay, and the main UI is interactive.
  await closeButton.click()
  await expect(guide).toBeHidden()
  await expect(page.getByTestId('tavro-shield-guide')).toHaveCount(0)
  report.assertions.closedByXBtn = true
  report.assertions.leftoverPopoverWrapper = await page
    .locator('[data-radix-popper-content-wrapper]')
    .count()
  expect(report.assertions.leftoverPopoverWrapper).toBe(0)
  report.assertions.mainUiHitTarget = await page.evaluate(() => {
    const state = document.querySelector('[data-testid="fixture-state"]')
    return state ? document.elementFromPoint(40, 40) === state : false
  })
  expect(report.assertions.mainUiHitTarget).toBe(true)
  await shot('02-after-close-button-click.png')

  // 3) Re-open, click outside → closes.
  await chip.click()
  await expect(guide).toBeVisible()
  await page.mouse.click(900, 400)
  await expect(guide).toBeHidden()
  report.assertions.closedByOutsideClick = true

  // 4) Re-open, press Escape → closes.
  await chip.click()
  await expect(guide).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()
  report.assertions.closedByEscape = true

  // 5) Re-open, click chip again (single toggle) → closes; reopening works too.
  await chip.click()
  await expect(guide).toBeVisible()
  await chip.click({ force: true })
  await page.waitForTimeout(300)
  const toggleClosed = (await page.getByTestId('tavro-shield-guide').count()) === 0
  report.assertions.closedByChipToggle = toggleClosed
  expect(toggleClosed).toBe(true)
  await chip.click()
  await expect(guide).toBeVisible()
  report.assertions.reopenedAfterToggle = true

  // 6) The "查看实时网络流量与连接" CTA still closes the popover and opens the network panel.
  await page.getByTestId('shield-guide-open-network').click()
  await expect(guide).toBeHidden()
  await expect(page.getByTestId('fixture-state')).toContainText('rightSidebarOpen=true')
  await expect(page.getByTestId('fixture-state')).toContainText('tab=network')
  await expect(page.getByTestId('fixture-network-sidebar')).toBeVisible()
  report.assertions.sidebarOpenedAfterCta = true
  await shot('03-network-panel-opened.png')
  const networkSetup = page.getByTestId('network-vm-setup-btn')
  await expect(networkSetup).toBeVisible()
  await expect(networkSetup).toContainText('一键配置隔离环境')
  await shot('05-network-one-click-setup.png')
  await networkSetup.click()
  await expect(page.getByTestId('network-vm-progress')).toBeVisible()
  await expect(page.getByTestId('network-vm-progress')).toContainText('正在更新隔离运行环境')
  await shot('06-network-setup-progress.png')
  report.assertions.guideSetupButton = true
  report.assertions.networkSetupProgress = true

  report.assertions.errors = errors
  expect(errors).toEqual([])
} finally {
  writeFileSync(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(path.join(evidenceDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(`Shield popover evidence: ${output}`)
  console.log(`Copied screenshots → ${evidenceDir}`)
  await app.close()
}
