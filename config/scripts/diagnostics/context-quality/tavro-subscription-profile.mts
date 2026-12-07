import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { getE2ECompletedOnboardingProfile } from '../../../../tests/e2e/desktop/electron-fixtures/e2e-completed-onboarding-profile.ts'
import { createElectronHomeIsolation } from '../../../../tests/e2e/desktop/electron-fixtures/electron-home-isolation.ts'
import type { SubscriptionQuota } from './subscription-quota-read.mts'

export const SAMPLE_LIMITS = {
  maxNewPrimaryPoints: 4,
  maxNewWeeklyPoints: 1,
  maxSubagents: 1,
  turnTimeoutMs: 90000
}

export async function readSystemCodexHashes(): Promise<string[]> {
  return Promise.all(
    ['config.toml', 'auth.json'].map(async (name) =>
      createHash('sha256')
        .update(await readFile(join(homedir(), '.codex', name)))
        .digest('hex')
    )
  )
}

export async function readSampleBudget(file: string) {
  const result: { observations: { before: SubscriptionQuota; settled: SubscriptionQuota }[] } =
    JSON.parse(await readFile(file, 'utf8'))
  const initial = result.observations[0]?.before
  const anchor = result.observations.at(-1)?.settled
  assert.ok(initial && anchor, 'Expected a prior quota experiment baseline')
  const withinBudget = (quota: SubscriptionQuota) => {
    for (const key of ['primary', 'secondary'] as const) {
      assert.ok(Number.isFinite(initial[key].used_percent))
      assert.ok(
        quota[key].used_percent >= anchor[key].used_percent,
        'Quota reading moved backwards'
      )
      assert.equal(quota[key].limit_window_seconds, anchor[key].limit_window_seconds)
      assert.ok(Math.abs(quota[key].reset_at - anchor[key].reset_at) <= 1, 'Quota window changed')
    }
    return (
      quota.allowed &&
      quota.primary.used_percent - initial.primary.used_percent <
        SAMPLE_LIMITS.maxNewPrimaryPoints &&
      quota.secondary.used_percent - initial.secondary.used_percent <
        SAMPLE_LIMITS.maxNewWeeklyPoints
    )
  }
  return { initial, anchor, withinBudget }
}

export async function prepareSubscriptionProfile(runtimeHome: string, delegate: boolean) {
  const temporary = await mkdtemp(join(tmpdir(), 'tavro-subscription-client-'))
  const profile = join(temporary, 'profile')
  const workspace = join(temporary, 'quota-sample')
  const accountId = 'quota-test'
  const accountHome = join(profile, 'codex-accounts', accountId, 'home')
  await mkdir(accountHome, { recursive: true, mode: 0o700 })
  await mkdir(workspace)
  await writeFile(join(accountHome, '.tavro-managed-home'), `${accountId}\n`, { mode: 0o600 })
  for (const name of ['auth.json', 'models_cache.json']) {
    await copyFile(join(runtimeHome, name), join(accountHome, name))
  }
  const rawAuth: { auth_mode: string; tokens: Record<string, string> } = JSON.parse(
    await readFile(join(accountHome, 'auth.json'), 'utf8')
  )
  assert.equal(rawAuth.auth_mode, 'chatgpt')
  const secrets = Object.values(rawAuth.tokens).filter(Boolean)
  const redact = (value: string) =>
    secrets.reduce((text, secret) => text.replaceAll(secret, '[REDACTED]'), value)
  const config = [
    'model = "gpt-6-astra"',
    'model_provider = "openai"',
    'model_reasoning_effort = "low"',
    'cli_auth_credentials_store = "file"',
    'forced_login_method = "chatgpt"',
    'sandbox_mode = "read-only"',
    'approval_policy = "never"',
    'web_search = "disabled"',
    '[features]',
    `multi_agent = ${delegate}`,
    'plugins = false',
    '[agents]',
    `enabled = ${delegate}`,
    'max_concurrent_threads_per_session = 1',
    'default_subagent_model = "gpt-6-astra"',
    'default_subagent_reasoning_effort = "low"'
  ].join('\n')
  await writeFile(join(accountHome, 'config.toml'), `${config}\n`, { mode: 0o600 })
  const seed = getE2ECompletedOnboardingProfile()
  const now = Date.now()
  const proxyEnv = Object.fromEntries(
    ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'].flatMap((key) =>
      process.env[key] ? [[key, process.env[key]!]] : []
    )
  )
  const inherited = {
    ...proxyEnv,
    ...Object.fromEntries(
      ['PATH', 'TMPDIR', 'LANG'].flatMap((key) =>
        process.env[key] ? [[key, process.env[key]!]] : []
      )
    )
  }
  const isolation = createElectronHomeIsolation({
    inheritedEnv: inherited,
    launchEnv: {},
    extraEnv: {},
    userDataDir: profile
  })
  await writeFile(
    join(profile, 'tavro-data.json'),
    JSON.stringify({
      ...seed,
      settings: {
        ...seed.settings,
        theme: 'light',
        uiLanguage: 'en',
        telemetry: { ...seed.settings.telemetry, optedIn: false },
        agentPermissionDefault: 'own',
        tabAutoGenerateTitle: false,
        httpProxyUrl: process.env.HTTPS_PROXY ?? '',
        codexManagedAccounts: [
          {
            id: accountId,
            email: 'quota-test@example.invalid',
            managedHomePath: accountHome,
            managedHomeRuntime: 'host',
            createdAt: now,
            updatedAt: now,
            lastAuthenticatedAt: now
          }
        ],
        activeCodexManagedAccountId: null,
        agentDefaultEnv: { codex: { NODE_USE_ENV_PROXY: '1', ...proxyEnv } }
      }
    })
  )
  return { temporary, profile, workspace, accountId, accountHome, isolation, redact }
}

export function subscriptionSamplePrompt(delegate: boolean): string {
  const task =
    'Given [{"id":"b","priority":2},{"id":"a","priority":2},{"id":"c","priority":1}], sort by priority descending then ASCII id ascending. Return exactly {"ids":["a","b","c"],"sum":5050}, where sum is 1+2+...+100. Do not browse, read files, use a shell or write files.'
  return delegate
    ? `This is a bounded quota test. Spawn exactly ONE subagent with model gpt-6-astra and reasoning effort low, with fresh context (no inherited history). Give it only this task: ${task} The child must not create agents. Wait for its single answer, close it, then return that exact JSON. No other tools except spawn/wait/close. Do not retry or create extra agents. If low is unavailable, stop and report it without using a higher effort.`
    : `This is a bounded quota test. Work alone; do not spawn agents. ${task}`
}
