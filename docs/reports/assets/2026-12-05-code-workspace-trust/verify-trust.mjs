import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const root = process.cwd()
const evidence = resolve(process.argv[2] ?? 'docs/reports/assets/2026-12-05-code-workspace-trust')
const temporary = await realpath(await mkdtemp(join(tmpdir(), 'tavro-code-trust-')))
const checks = []
const diagnostics = []
const result = { viewport: { width: 1440, height: 960 }, checks, diagnostics }
const processes = []
let browser
let running
let bridge
let blocker
let page
await mkdir(evidence, { recursive: true })

try {
  const entry = join(temporary, 'entry.ts')
  await writeFile(
    entry,
    [
      `export * from ${JSON.stringify(join(root, 'src/main/code-workbench/code-server-origin.ts'))}`,
      `export * from ${JSON.stringify(join(root, 'src/main/code-workbench/code-server-runtime.ts'))}`,
      `export * from ${JSON.stringify(join(root, 'src/main/code-workbench/code-server-process.ts'))}`,
      `export * from ${JSON.stringify(join(root, 'src/main/code-workbench/code-server-extension-bridge.ts'))}`,
      `export * from ${JSON.stringify(join(root, 'src/main/code-workbench/code-server-auth.ts'))}`
    ].join('\n')
  )
  const bundle = join(temporary, 'runtime.cjs')
  const supervisorEntry = join(temporary, 'code-server-supervisor-entry.cjs')
  for (const [source, outfile] of [
    [entry, bundle],
    [join(root, 'src/main/code-workbench/code-server-supervisor-entry.ts'), supervisorEntry]
  ]) {
    await build({
      entryPoints: [source],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent',
      external: ['electron']
    })
  }
  const api = createRequire(import.meta.url)(bundle)
  const project = join(temporary, 'project')
  const otherProject = join(temporary, 'other-project')
  const home = join(temporary, 'home')
  for (const directory of [project, otherProject, home]) {
    await mkdir(directory)
  }
  const runtimePaths = {
    runtimeDirectory: join(root, '.dravion/code-server-runtime'),
    extensionDirectory: join(root, 'resources/code-workbench-extension'),
    profileDirectory: join(temporary, 'profile'),
    supervisorEntry
  }
  const runtime = await api.prepareCodeRuntime(runtimePaths, project, true)
  const otherRuntime = await api.prepareCodeRuntime(runtimePaths, otherProject, true)

  async function start(targetRuntime, folder) {
    const port = await api.readCodeServerPort(targetRuntime.userDataDirectory)
    const session = randomUUID()
    const password = randomBytes(32).toString('hex')
    let connected
    const ready = new Promise((resolve) => {
      connected = resolve
    })
    bridge = await api.createCodeExtensionBridge(
      folder,
      (state) => {
        if (state.dirtyCount !== null) {
          connected()
        }
      },
      () => {}
    )
    running = api.startCodeServerProcess(
      targetRuntime,
      folder,
      {
        PATH: process.env.PATH,
        HOME: home,
        USERPROFILE: home,
        LANG: 'en_US.UTF-8',
        PASSWORD: password,
        DRAVION_CODE_BRIDGE_URL: bridge.url,
        DRAVION_CODE_SESSION_ID: session,
        DRAVION_CODE_ROOT: folder,
        TAVRO_BACKGROUND_LAUNCH: '1'
      },
      new AbortController().signal,
      () => {},
      session,
      join(temporary, `${session}.sock`),
      port
    )
    processes.push(running.pid)
    const origin = await running.ready
    await api.rememberCodeServerOrigin(targetRuntime.userDataDirectory, origin)
    const cookie = await api.loginCodeServer(origin, password, new AbortController().signal)
    const context = await chromium.launchPersistentContext(join(temporary, 'browser-profile'), {
      headless: true,
      executablePath: process.argv[3],
      viewport: result.viewport
    })
    browser = context
    result.browserVersion = context.browser()?.version()
    await context.addCookies([
      { name: cookie.name, value: cookie.value, url: origin, httpOnly: true }
    ])
    page = await context.newPage()
    page.on('pageerror', (error) => diagnostics.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') {
        diagnostics.push(message.text().slice(0, 1000))
      }
    })
    page.setDefaultTimeout(20_000)
    const url = new URL(origin)
    url.searchParams.set('folder', folder)
    await page.goto(url.href)
    await page.locator('.monaco-workbench').waitFor({ timeout: 45_000 })
    let timer
    await Promise.race([
      ready,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Native Code bridge did not become ready')),
          45_000
        )
      })
    ]).finally(() => clearTimeout(timer))
    return origin
  }

  async function stop() {
    await browser?.close()
    browser = undefined
    await running?.stop()
    running = undefined
    await bridge?.close()
    bridge = undefined
  }

  async function palette(command) {
    const modal = page.getByRole('button', { name: 'Close Modal Editor (Escape)', exact: true })
    if (await modal.isVisible()) {
      await modal.click()
    }
    await page.locator('.command-center').click()
    const picker = page.locator('.quick-input-widget')
    await picker.locator('input').fill(`>${command}`)
    await picker.getByRole('option').filter({ hasText: command }).first().click({ timeout: 45_000 })
    await picker.waitFor({ state: 'hidden' })
  }

  const restricted = () => page.getByRole('button', { name: /^Restricted Mode:/ })
  result.firstOrigin = await start(runtime, project)
  await restricted().waitFor({ state: 'visible' })
  await page.screenshot({ path: join(evidence, 'first-open-restricted.png') })
  checks.push('First open remains restricted; no automatic grant')
  await palette('Terminal: Create New Terminal')
  await page.getByRole('button', { name: 'Trust Folder & Continue', exact: true }).click()
  await restricted().waitFor({ state: 'hidden' })
  await page.getByRole('textbox', { name: /^Terminal \d/ }).waitFor({ state: 'attached' })
  await page.screenshot({ path: join(evidence, 'trusted.png') })
  checks.push('Native trust confirmation enables the terminal and removes the restricted banner')
  await palette('Workspaces: Manage Workspace Trust')
  await page.getByText('You trust this folder', { exact: true }).waitFor({ state: 'visible' })
  await page.screenshot({ path: join(evidence, 'trusted-settings.png') })
  await page
    .locator('body')
    .ariaSnapshot()
    .then((text) => writeFile(join(evidence, 'trusted-aria.txt'), text))
  await stop()

  result.restartedOrigin = await start(runtime, project)
  assert.equal(result.restartedOrigin, result.firstOrigin)
  await palette('Workspaces: Manage Workspace Trust')
  await page.getByText('You trust this folder', { exact: true }).waitFor({ state: 'visible' })
  assert.equal(await restricted().count(), 0)
  await page.screenshot({ path: join(evidence, 'restarted-trusted.png') })
  checks.push(
    'Restarted browser and server preserve native trust in the persistent profile at the same origin'
  )
  await stop()

  await api.rememberCodeServerOrigin(otherRuntime.userDataDirectory, result.firstOrigin)
  result.otherOrigin = await start(otherRuntime, otherProject)
  assert.equal(result.otherOrigin, result.firstOrigin)
  await restricted().waitFor({ state: 'visible' })
  await page.screenshot({ path: join(evidence, 'other-project-restricted.png') })
  checks.push('Another ordinary folder stays untrusted even when the OS reuses the trusted port')
  await stop()

  await start(runtime, project)
  await palette('Workspaces: Manage Workspace Trust')
  await page.getByText('You trust this folder', { exact: true }).waitFor({ state: 'visible' })
  await page
    .getByRole('list', { name: 'Trusted Folders & Workspaces' })
    .getByRole('listitem')
    .hover()
  await page.locator('.codicon-workspace-trust-editor-remove-folder').click()
  await restricted().waitFor({ state: 'visible' })
  await stop()

  await start(runtime, project)
  await restricted().waitFor({ state: 'visible' })
  await page.screenshot({ path: join(evidence, 'revoked-after-restart.png') })
  checks.push('Native trust revocation persists after another server/browser restart')
  await stop()

  const port = await api.readCodeServerPort(runtime.userDataDirectory)
  blocker = createServer()
  await new Promise((resolve, reject) => {
    blocker.once('error', reject)
    blocker.listen(port, '127.0.0.1', resolve)
  })
  let conflict
  try {
    await start(runtime, project)
  } catch (error) {
    conflict = error.message
  } finally {
    await stop()
  }
  assert.match(conflict, /saved Code workspace address .* is in use/)
  assert.equal(await api.readCodeServerPort(runtime.userDataDirectory), port)
  result.portConflict = conflict
  checks.push('Occupied saved port fails explicitly and never changes the persisted origin')
  result.passed = true
} catch (error) {
  result.passed = false
  result.error = error.stack
  if (page && !page.isClosed()) {
    await writeFile(join(evidence, 'failure-aria.txt'), await page.locator('body').ariaSnapshot())
    await page.screenshot({ path: join(evidence, 'failure.png') })
  }
} finally {
  const cleanup = await Promise.allSettled([
    browser?.close(),
    running?.stop(),
    bridge?.close(),
    blocker
      ? new Promise((resolve, reject) =>
          blocker.close((error) => (error ? reject(error) : resolve()))
        )
      : undefined
  ])
  result.cleanupErrors = cleanup
    .filter((entry) => entry.status === 'rejected')
    .map((entry) => String(entry.reason))
  result.remainingSupervisors = processes.filter((pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      if (error.code !== 'ESRCH') {
        throw error
      }
      return false
    }
  })
  await rm(temporary, { recursive: true, force: true })
  result.temporaryRemoved = true
  await writeFile(join(evidence, 'runtime-result.json'), `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed || result.cleanupErrors.length || result.remainingSupervisors.length) {
    process.exitCode = 1
  }
}
