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
const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'agy-command-home-')))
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

const shots = path.join(root, 'docs/reports/assets/agy-command-default-collapsed')
mkdirSync(shots, { recursive: true })
const parent = path.join(root, '.bench-fixtures')
mkdirSync(parent, { recursive: true })
const output = mkdtempSync(path.join(parent, 'agy-command-collapsed-'))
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
  await page.goto(pathToFileURL(path.join(output, 'renderer/index.html')).href)
  const card = page.locator('[data-antigravity-command-card="true"]').first()
  const liveCard = page.locator('[data-antigravity-command-card="true"]').nth(1)
  const line = card.locator('[data-native-chat-tool-line]')
  await expect(line).toHaveAttribute('aria-expanded', 'false')
  await expect(liveCard.locator('[data-native-chat-tool-line]')).toHaveAttribute(
    'aria-expanded',
    'false'
  )
  await expect(card).not.toContainText('Found 0 warnings')
  await expect(page.locator('[data-native-chat-tool-run-title].animate-pulse')).toBeVisible()
  const allow = page.getByRole('button', { name: 'Allow', exact: true })
  await expect(allow).toBeVisible()
  await page.locator('#root').screenshot({
    path: path.join(shots, '01-collapsed.png')
  })
  await line.click()
  await expect(line).toHaveAttribute('aria-expanded', 'true')
  const commandOutput = card.getByText('Found 0 warnings and 0 errors.')
  await expect(commandOutput).toBeVisible()
  await expect(card).toContainText('--deny-warnings')
  await card.locator('[data-slot="collapsible-content"]').evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished))
  })
  await page.locator('#root').screenshot({
    path: path.join(shots, '02-expanded.png')
  })
  await line.click()
  await expect(line).toHaveAttribute('aria-expanded', 'false')
  await expect(card).not.toContainText('Found 0 warnings')
  await allow.click()
  await expect(page.locator('[data-approval-choice]')).toHaveAttribute(
    'data-approval-choice',
    'accept'
  )
  expect(errors).toEqual([])
  const windows = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => [window.isVisible(), window.isFocused()])
  )
  expect(windows).toEqual([[false, false]])
  console.log(`PASS ${shots}`)
} finally {
  await app.close()
}
