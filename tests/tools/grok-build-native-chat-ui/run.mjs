import { _electron as electron, expect } from '@stablyai/playwright-test'
import { build as buildMain } from 'esbuild'
import { build as buildRenderer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'grok-chat-ui-home-')))
process.env.HOME = home
process.env.USERPROFILE = home
process.env.TAVRO_BACKGROUND_LAUNCH = '1'
process.env.TAVRO_DISABLE_MACOS_LOGIN_SHELL = '1'
for (const name of [
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_STATE_HOME',
  'XDG_CACHE_HOME',
  'XDG_RUNTIME_DIR',
  'APPDATA',
  'LOCALAPPDATA',
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  'TAVRO_E2E_USER_DATA_DIR',
  'TAVRO_E2E_HOME_DIR'
]) {
  const directory = path.join(home, name)
  mkdirSync(directory, { recursive: true })
  process.env[name] = directory
}
const realHome = userInfo().homedir
expect(realHome === home || realHome.startsWith(home + path.sep)).toBe(false)

const shots = path.join(root, 'docs/reports/assets/grok-build-native-chat-ui')
mkdirSync(shots, { recursive: true })
const parent = path.join(root, '.bench-fixtures')
mkdirSync(parent, { recursive: true })
const output = mkdtempSync(path.join(parent, 'grok-build-chat-ui-'))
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
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.join(root, 'src/renderer/src') } },
  build: { outDir: path.join(output, 'renderer'), emptyOutDir: true }
})

const { ELECTRON_RUN_AS_NODE: _node, ...env } = process.env
const app = await electron.launch({
  args: [main, '--password-store=basic', '--use-mock-keychain'],
  env
})
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 900, height: 1400 })
  await page.goto(pathToFileURL(path.join(output, 'renderer/index.html')).href)
  const light = page.locator('[data-scene="light-live"]')
  const dark = page.locator('[data-scene="dark-settled"]')
  await expect(light.getByText('思考了 11秒')).toBeVisible()
  await expect(light.locator('[data-grok-build-dot-grid] > span')).toHaveCount(9)
  await expect(light.locator('[data-task-working-shimmer]')).toBeVisible()
  await expect(light.locator('[data-grok-build-elapsed]')).toContainText('秒')
  await expect(light.getByText('读取', { exact: true })).toBeVisible()
  await expect(light.locator('[title="/workspace/.grok/skills/og/SKILL.md"]').first()).toBeVisible()
  await expect(light.getByText('已搜索“dashboard”的文件')).toBeVisible()
  await expect(light.getByRole('button', { name: '允许', exact: true })).toBeVisible()
  await light.screenshot({ path: path.join(shots, '01-light-running.png') })

  await light.getByRole('button', { name: '思考了 11秒' }).click()
  await expect(light.getByText('先核对现有间距，再决定颜色要不要收一点。')).toBeVisible()
  const tool = light.locator('[data-grok-build-tool-line]').first()
  await tool.getByText('读取', { exact: true }).click()
  await expect(tool.locator('[data-native-chat-tool-line]')).toHaveAttribute(
    'aria-expanded',
    'true'
  )
  await expect(light.getByText('name: grok-build')).toBeVisible()
  await light.screenshot({ path: path.join(shots, '02-light-expanded.png') })

  await expect(dark.locator('[data-grok-build-dot-grid]')).toHaveCount(0)
  await expect(dark.locator('[data-task-working-shimmer]')).toHaveCount(0)
  await expect(dark.getByText('用时 33秒')).toBeVisible()
  await expect(dark.locator('[data-grok-user-bubble="true"]')).toBeVisible()
  await dark.screenshot({ path: path.join(shots, '03-dark-settled.png') })

  expect(errors).toEqual([])
  console.log(`PASS ${shots}`)
} finally {
  await app.close()
}
