import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { _electron, type ElectronApplication, type Page } from '@stablyai/playwright-test'
import { z } from 'zod'
import { getElectronIsolatedKeychainArgs } from '../../../../tests/e2e/desktop/electron-fixtures/electron-launch-args.ts'
import { closeElectronAppForE2E } from '../../../../tests/e2e/desktop/electron-fixtures/electron-process-shutdown.ts'
import { structuredAgentSessionCreateParams } from '../../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-create.ts'
import { structuredAgentSessionStatusPaneKey } from '../../../../src/shared/agent-session/view/structured-agent-session-tab.ts'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionPayloadFingerprint
} from '../../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation.ts'
import { readSubscriptionQuota, type SubscriptionQuota } from './subscription-quota-read.mts'
import {
  prepareSubscriptionProfile,
  readSampleBudget,
  readSystemCodexHashes,
  SAMPLE_LIMITS,
  subscriptionSamplePrompt
} from './tavro-subscription-profile.mts'

const SampleHistorySchema = z.object({
  ok: z.boolean(),
  page: z
    .object({
      working: z.boolean(),
      fence: z.number().int().nonnegative().optional(),
      latestTurn: z
        .object({ turn: z.object({ state: z.string() }).passthrough() })
        .passthrough()
        .nullish(),
      submissions: z.array(z.object({ dispatchState: z.string() }).passthrough())
    })
    .passthrough()
})

const { values } = parseArgs({
  options: {
    'runtime-home': { type: 'string' },
    destination: { type: 'string' },
    'baseline-result': { type: 'string' },
    mode: { type: 'string' },
    executable: { type: 'string' },
    'prepare-only': { type: 'boolean', default: false }
  }
})
assert.ok(
  values['runtime-home'] && values.destination && values.executable && values['baseline-result']
)
assert.ok(values.mode === 'direct' || values.mode === 'delegate')
const destination = resolve(values.destination)
await mkdir(destination, { recursive: true })
const suffix = `tavro-${values.mode}${values['prepare-only'] ? '-prepare' : ''}`
const resultPath = join(destination, `${suffix}.json`)
await writeFile(resultPath, '', { flag: 'wx' })
const budget = await readSampleBudget(values['baseline-result'])
const { temporary, profile, workspace, accountId, accountHome, isolation, redact } =
  await prepareSubscriptionProfile(values['runtime-home'], values.mode === 'delegate')
const systemBefore = await readSystemCodexHashes()
const quota: (SubscriptionQuota & { stage: string })[] = []
const errors: string[] = []
const record: Record<string, unknown> = {
  startedAt: new Date().toISOString(),
  mode: values.mode,
  prepareOnly: values['prepare-only'],
  temporary,
  accountHome,
  requestSent: false,
  limits: SAMPLE_LIMITS,
  baseline: budget.initial,
  windowAnchor: budget.anchor,
  quota,
  errors
}
const save = () => writeFile(resultPath, `${JSON.stringify(record, null, 2)}\n`)
await save()
let app: ElectronApplication | undefined
let page: Page | undefined
let sessionId: string | undefined
let frame: z.infer<typeof SampleHistorySchema>['page'] | undefined
async function rpc(method: string, params?: unknown): Promise<unknown> {
  const reply = await page!.evaluate(
    ({ method, params }) => window.api.runtime.call({ method, params }),
    { method, params }
  )
  assert.ok(reply.ok, `${method}: ${redact(JSON.stringify(reply))}`)
  return reply.result
}
async function cancel() {
  if (!sessionId || !frame?.working) {
    return
  }
  await rpc('agentSession.cancel', {
    envelope: {
      sessionId,
      expectedRuntimeFence: frame.fence,
      clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
      payloadFingerprint: structuredAgentSessionPayloadFingerprint({
        method: 'agentSession.cancel',
        sessionId,
        fields: {}
      })
    }
  })
}
async function captureQuota(stage: string) {
  const current = await readSubscriptionQuota(accountHome)
  quota.push({ stage, ...current })
  return current
}
async function sendSample(editor: ReturnType<Page['locator']>) {
  const prompt = subscriptionSamplePrompt(values.mode === 'delegate')
  record.prompt = prompt
  assert.ok(
    budget.withinBudget(await captureQuota('presend')),
    'Client sample quota stop threshold reached before send'
  )
  await editor.fill(prompt)
  record.sentAt = new Date().toISOString()
  await editor.press('Enter')
  record.requestSent = true
  await save()
  const deadline = Date.now() + SAMPLE_LIMITS.turnTimeoutMs
  let lastQuotaAt = Date.now()
  while (Date.now() < deadline) {
    const history = SampleHistorySchema.parse(
      await rpc('agentSession.history', { sessionId, direction: 'tail', limit: 200 })
    )
    assert.ok(history.ok)
    frame = history.page
    if (frame.latestTurn?.turn.state === 'completed' && !frame.working) {
      break
    }
    if (!frame.working && frame.submissions.some((s) => s.dispatchState === 'rejected')) {
      break
    }
    if (Date.now() - lastQuotaAt >= 10000) {
      const current = await captureQuota('during')
      lastQuotaAt = Date.now()
      if (!budget.withinBudget(current)) {
        record.stopReason = 'Cumulative client-sample quota threshold reached'
        await cancel()
        break
      }
    }
    await delay(300)
  }
  record.history = frame
  record.completed = frame?.latestTurn?.turn.state === 'completed' && !frame?.working
  if (!record.completed) {
    await cancel()
  }
  await captureQuota('immediate')
  await delay(15000)
  await captureQuota('settled')
}
try {
  assert.ok(
    budget.withinBudget(await captureQuota('before')),
    'Client sample quota stop threshold already reached'
  )
  app = await _electron.launch({
    executablePath: resolve(values.executable),
    args: [
      ...getElectronIsolatedKeychainArgs(),
      '-ApplePersistenceIgnoreState',
      'YES',
      `--user-data-dir=${profile}`
    ],
    env: {
      ...isolation.env,
      TAVRO_USER_DATA_PATH: profile,
      TAVRO_AGENT_CACHE_DIR: join(profile, 'agent-cache'),
      TAVRO_BACKGROUND_LAUNCH: '1',
      TAVRO_E2E_HEADLESS: '1',
      NODE_USE_ENV_PROXY: '1'
    },
    timeout: 45000
  })
  const identity = await app.evaluate(({ app, BrowserWindow }) => ({
    version: app.getVersion(),
    packaged: app.isPackaged,
    hidden: BrowserWindow.getAllWindows().every((w) => !w.isVisible()),
    profile: app.getPath('userData'),
    home: app.getPath('home')
  }))
  record.identity = identity
  assert.ok(identity.packaged && identity.hidden)
  assert.equal(resolve(identity.profile), resolve(profile))
  assert.equal(resolve(identity.home), resolve(isolation.isolatedHome))
  page = await app.firstWindow({ timeout: 30000 })
  page.setDefaultTimeout(12000)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.waitForFunction(() => Boolean(window.api?.runtime))
  await rpc('repo.add', { path: workspace, kind: 'folder' })
  const worktrees = z
    .object({ worktrees: z.array(z.object({ id: z.string(), path: z.string() })) })
    .parse(await rpc('worktree.list', {}))
  const worktree = worktrees.worktrees.find((w) => w.path === workspace)
  assert.ok(worktree)
  sessionId = randomUUID()
  const created = z.object({ ok: z.boolean() }).parse(
    await rpc(
      'agentSession.create',
      structuredAgentSessionCreateParams({
        sessionId,
        worktree: worktree.id,
        agent: 'codex',
        randomUuid: randomUUID
      })
    )
  )
  assert.ok(created.ok, redact(JSON.stringify(created)))
  await page.evaluate(
    ({ id, account }) =>
      window.api.ccSwitch.select({
        sessionId: id,
        route: {
          app: 'codex',
          providerId: `account:${account}`,
          model: 'gpt-6-astra',
          effort: 'low'
        }
      }),
    { id: sessionId, account: accountId }
  )
  const selection = await page.evaluate((id) => window.api.ccSwitch.selection(id), sessionId)
  record.selection = selection
  assert.equal(selection.route?.providerId, `account:${accountId}`)
  assert.equal(selection.route?.model, 'gpt-6-astra')
  assert.equal(selection.route?.effort, 'low')
  record.options = await rpc('agentSession.options', { sessionId })
  await save()
  const header = page.locator('[data-repo-header-id]').filter({ hasText: 'quota-sample' }).first()
  if ((await header.count()) && (await header.getAttribute('aria-expanded')) === 'false') {
    await header.click()
  }
  await page
    .locator(`[data-workspace-agent-row="${structuredAgentSessionStatusPaneKey(sessionId)}"]`)
    .first()
    .click()
  const editor = page.locator('[data-native-chat-prompt-editor="true"]').filter({ visible: true })
  await editor.waitFor({ state: 'visible' })
  record.visibleControls = await page.locator('button').allTextContents()
  if (!values['prepare-only']) {
    await sendSample(editor)
  }
  await page.screenshot({ path: join(destination, `${suffix}.png`), animations: 'disabled' })
  record.hiddenAtEnd = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().every((w) => !w.isVisible())
  )
  assert.ok(record.hiddenAtEnd)
} catch (error) {
  errors.push(redact(String(error)))
  process.exitCode = 1
  if (page) {
    record.visibleFailure = redact((await page.locator('body').innerText()).slice(-5000))
  }
} finally {
  try {
    if (app) {
      await closeElectronAppForE2E(app, { cleanupDaemonsForUserDataDir: profile })
    }
    record.appClosed = true
    record.systemConfigAndAuthUnchanged = (await readSystemCodexHashes()).every(
      (hash, index) => hash === systemBefore[index]
    )
    const sessions = join(accountHome, 'sessions')
    record.rollouts = await readdir(sessions, { recursive: true })
      .then((entries) => entries.filter((p) => p.endsWith('.jsonl')).map((p) => join(sessions, p)))
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') {
          return []
        }
        throw error
      })
  } catch (error) {
    errors.push(redact(`Cleanup or evidence collection failed: ${String(error)}`))
    process.exitCode = 1
  }
  record.finishedAt = new Date().toISOString()
  await save()
  console.log(
    JSON.stringify({
      mode: values.mode,
      requestSent: record.requestSent,
      completed: record.completed,
      errors,
      temporary,
      systemConfigAndAuthUnchanged: record.systemConfigAndAuthUnchanged,
      quota: quota.map((q) => [q.stage, q.primary.used_percent, q.secondary.used_percent])
    })
  )
}
