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
const output = mkdtempSync(path.join(parent, 'shield-five-fixes-'))
const evidenceDir = path.join(root, 'docs/reports/assets/shield-five-fixes')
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
  build: {
    outDir: path.join(output, 'renderer'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.join(import.meta.dirname, 'index-five-fixes.html')
    }
  }
})

const { ELECTRON_RUN_AS_NODE: _runAsNode, ...env } = process.env
const app = await electron.launch({
  args: ['--no-sandbox', main],
  env: { ...env, TAVRO_BACKGROUND_LAUNCH: '1' }
})

const report = {
  scope: 'Tavro Shield 5 fixes verification in hidden Electron/CDP',
  screenshots: {},
  assertions: {}
}

try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error)
  })
  await page.goto(pathToFileURL(path.join(output, 'renderer/index-five-fixes.html')).href)
  const chip = page.getByTestId('tavro-shield-chip')
  await expect(chip).toBeVisible()
  const cdp = await page.context().newCDPSession(page)

  const shot = async (name) => {
    await page.evaluate(async () => {
      await Promise.all(
        document.getAnimations().map((animation) => animation.finished.catch(() => {}))
      )
    })
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    const dest = path.join(evidenceDir, name)
    writeFileSync(path.join(output, name), Buffer.from(data, 'base64'))
    copyFileSync(path.join(output, name), dest)
    report.screenshots[name] = dest
  }

  // Screenshot 1: Grok chat composer bottom-left shows TavroShieldChip.
  expect(await chip.getAttribute('data-shield-engine')).toBe('grok')
  expect(await chip.getAttribute('data-shield-tier')).toBe('container')
  report.assertions.grokChipVisible = true
  await shot('01-grok-composer-shield-chip.png')

  // Screenshot 2: Click chip → popover shows 关闭防护 mode, 关闭防护 btn, and × close btn.
  await chip.click()
  const guide = page.getByTestId('tavro-shield-guide')
  await expect(guide).toBeVisible()
  await expect(page.getByTestId('shield-guide-mode-off')).toBeVisible()
  await expect(page.getByTestId('shield-guide-disable-btn')).toBeVisible()
  await expect(page.getByTestId('shield-guide-close-btn')).toBeVisible()
  report.assertions.popoverHasOffModeAndCloseBtn = true
  await shot('02-shield-popover-with-disable-and-close.png')

  // Screenshot 3: Open right-side Network panel, expand advanced isolation section, disable Full Isolation, verify instant sync.
  await page.getByTestId('shield-guide-open-network').click()
  await expect(guide).toBeHidden()
  const sidebar = page.getByTestId('fixture-network-sidebar')
  await expect(sidebar).toBeVisible()
  const advancedToggle = sidebar.getByRole('button', { name: '高级隔离设置' })
  if (await advancedToggle.isVisible()) {
    await advancedToggle.click()
  }
  const isolationToggle = sidebar.locator('[data-network-isolation-row] [role="switch"]')
  await expect(isolationToggle).toBeVisible()
  await expect(isolationToggle).toBeChecked()
  await isolationToggle.click()
  await expect(isolationToggle).not.toBeChecked()
  await expect(chip).toHaveAttribute('data-shield-tier', 'off')
  await expect(chip).toHaveAttribute('data-shield-tone', 'off')
  report.assertions.syncedOffFromNetworkPanel = true
  await shot('03-network-panel-off-synced-to-composer.png')

  // Screenshot 4: Verify ×, outside click, Escape close popover, and toast notice is shown.
  await chip.click()
  await expect(guide).toBeVisible()
  await expect(page.getByTestId('shield-guide-status')).toContainText('防护已关闭')
  await page.getByTestId('shield-guide-close-btn').click()
  await expect(guide).toBeHidden()
  await chip.click()
  await expect(guide).toBeVisible()
  await page.mouse.click(400, 120)
  await expect(guide).toBeHidden()
  await chip.click()
  await expect(guide).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()
  // Switch back to container then off to show toast clearly in Screenshot 4.
  await isolationToggle.click()
  await expect(chip).toHaveAttribute('data-shield-tier', 'container')
  await isolationToggle.click()
  await expect(chip).toHaveAttribute('data-shield-tier', 'off')
  await expect(page.getByText('已切回本机运行，当前会话将在下条消息生效')).toBeVisible()
  report.assertions.closedByXOutsideEscAndToastVisible = true
  await shot('04-close-paths-and-host-switch-toast.png')

  report.assertions.errors = errors
  expect(errors).toEqual([])
} finally {
  writeFileSync(path.join(evidenceDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  await app.close()
}
console.log(JSON.stringify(report, null, 2))
