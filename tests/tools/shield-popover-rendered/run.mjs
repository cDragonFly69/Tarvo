import { _electron as electron, expect } from '@stablyai/playwright-test'
import { build as buildMain } from 'esbuild'
import { build as buildRenderer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
if (process.env.TAVRO_BACKGROUND_LAUNCH !== '1') {
  throw new Error('Requires TAVRO_BACKGROUND_LAUNCH=1')
}
const root = fileURLToPath(new URL('../../../', import.meta.url))
const parent = path.join(root, '.bench-fixtures')
mkdirSync(parent, { recursive: true })
const output = mkdtempSync(path.join(parent, 'shield-popover-'))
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
  scope: 'Production TavroShieldChip with guidance popover in hidden Electron/CDP',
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
  // Screenshot 1: click chip → guidance popover; chip remains safe tone; sidebar not opened.
  await chip.click()
  const guide = page.getByTestId('tavro-shield-guide')
  await expect(guide).toBeVisible()
  await expect(page.getByTestId('shield-guide-status')).toContainText('完全隔离已开启')
  const tone = await chip.getAttribute('data-shield-tone')
  report.assertions.chipToneAfterClick = tone
  report.assertions.sidebarOpenedBeforeCta = await page.getByTestId('fixture-state').innerText()
  report.assertions.popoverVisible = await guide.isVisible()
  report.assertions.sidebarStillClosed = await page.getByTestId('fixture-state').isVisible()
  // verify safe tone (not a yellow warning): dataset is 'protected' or 'stale'
  expect(['protected', 'stale']).toContain(tone)
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => {}))
    )
  })
  const cdp = await page.context().newCDPSession(page)
  let { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(path.join(output, 'shield-popover-guide.png'), Buffer.from(data, 'base64'))
  // Screenshot 2: click "查看实时网络流量与连接" → popover closes and sidebar opens on network.
  await page.getByTestId('shield-guide-open-network').click()
  await expect(guide).toBeHidden()
  await expect(page.getByTestId('fixture-state')).toContainText('rightSidebarOpen=true')
  await expect(page.getByTestId('fixture-state')).toContainText('tab=network')
  await expect(page.getByTestId('fixture-network-sidebar')).toBeVisible()
  report.assertions.sidebarOpenedAfterCta = true
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => {}))
    )
  })
  // Expand the advanced isolation settings so the corrected subtitle is visible in the shot.
  await page.getByText('高级隔离设置').click()
  await expect(page.getByText('已开启，当前及后续对话均在独立隔离环境中运行')).toBeVisible()
  ;({ data } = await cdp.send('Page.captureScreenshot', { format: 'png' }))
  writeFileSync(path.join(output, 'shield-network-opened.png'), Buffer.from(data, 'base64'))
  report.assertions.errors = errors
  expect(errors).toEqual([])
} finally {
  writeFileSync(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(`Shield popover evidence: ${output}`)
  await app.close()
}
