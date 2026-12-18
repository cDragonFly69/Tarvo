/* eslint-disable max-lines -- Why: one-file acceptance probe keeps launch resolution, real provider checks, and both ACP sessions together for reproducible evidence. */
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { setAppEnvironment } from '../../../../src/shared/app-lifecycle/app-environment'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../../../src/main/antigravity/antigravity-acp-launch-spec'
import { antigravityHostAccountHome } from '../../../../src/main/antigravity/antigravity-host-acp'
import { antigravityAgyTavroAccountHome } from '../../../../src/main/antigravity/antigravity-agy-tavro-home'
import { resolveAcpLaunchInvocation } from '../../../../src/main/acp/launch/acp-structured-launch-resolution'
import { childEnvironmentView } from '../../../../src/main/acp/launch/acp-structured-launch-skill-roots'
import { createAcpAgentConnection } from '../../../../src/main/acp/process/acp-agent-connection'
import {
  bindCcSwitchCliRoute,
  resolveBoundCcSwitchCliRoute
} from '../../../../src/main/cc-switch/cc-switch-session-route'
import { resolveCcSwitchCliProvider } from '../../../../src/main/cc-switch/cc-switch-provider'
import { CcSwitchRouteWorkerClient } from '../../../../src/main/cc-switch/cc-switch-route-worker-client'
import {
  buildCcSwitchAntigravityLaunch,
  nativeAgyGatewayBaseURL
} from '../../../../src/main/cc-switch/cc-switch-antigravity-launch'

const agyPath = process.argv[2] ?? '/Users/dragonfly/.local/bin/agy'
const receiptPath = process.argv[3]
if (!receiptPath) {
  throw new Error('usage: dual-session-acceptance.ts <agy-path> <receipt.json>')
}

const realHome = homedir()
const tempDirs: string[] = []
async function temp(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

setAppEnvironment({
  getPath: (name) => (name === 'exe' ? process.execPath : process.cwd()),
  getAppPath: () => process.cwd(),
  getVersion: () => 'antigravity-dual-session-probe',
  isPackaged: () => false,
  onWillQuit: () => {},
  exit: (code) => process.exit(code),
  getAppMetrics: () => []
})

// The launch worker runs in a compiled entry beside the main bundle; resolve through the same real
// CC Switch reader on this host without spawning that bundle-only worker.
;(CcSwitchRouteWorkerClient.prototype as unknown as { bound: unknown }).bound = async (
  binding: Parameters<typeof resolveBoundCcSwitchCliRoute>[0]
) => resolveBoundCcSwitchCliRoute(binding)

const strippedInherited: NodeJS.ProcessEnv = { ...process.env }
for (const key of [
  'GEMINI_API_KEY',
  'GOOGLE_GEMINI_BASE_URL',
  'GEMINI_MODEL',
  'GEMINI_CLI_CUSTOM_HEADERS',
  'GOOGLE_API_KEY',
  'GOOGLE_GENAI_USE_VERTEXAI',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GEMINI_HOME'
]) {
  delete strippedInherited[key]
}
for (const key of Object.keys(strippedInherited)) {
  if (key.startsWith('AGY_')) {
    delete strippedInherited[key]
  }
}

function cleanShell(home: string): Record<string, string> {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: home,
    USER: process.env.USER ?? 'dragonfly',
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    TMPDIR: process.env.TMPDIR ?? tmpdir()
  }
}

async function main() {
  const providerRoute = (id: string) => ({
    app: 'antigravity' as const,
    providerId: `ccs-${createHash('sha256')
      .update(JSON.stringify(['gemini', id]))
      .digest('hex')}`,
    model: 'gemini-4-neon'
  })

  const cleanRoute = providerRoute('agentroute-neon-clean-test-20261218')
  const cleanProvider = resolveCcSwitchCliProvider(cleanRoute)
  const cleanBinding = bindCcSwitchCliRoute(cleanRoute)
  const realProviders = [
    ['agentroute-neon-clean-test-20261218', 'AgentRouter Neon 测试（无自定义头）'],
    ['cc-gemini-neon', 'agentroute'],
    ['fcf1256e-fa0b-4cbd-afeb-7cf314b6b864', 'any']
  ].map(([id, name]) => {
    const route = providerRoute(id)
    const provider = resolveCcSwitchCliProvider(route)
    return {
      name,
      baseURL: provider.baseURL,
      bearer: provider.bearer,
      customHeaderNames: Object.keys(provider.customHeaders ?? {}),
      nativeAgyGatewayBaseURL: nativeAgyGatewayBaseURL(provider) ?? null
    }
  })

  const cleanLaunch = await buildCcSwitchAntigravityLaunch(cleanBinding)

  type SessionReceipt = {
    label: string
    passed: boolean
    accountLogin: string
    command: string
    args: string[]
    envSummary: {
      hasGeminiApiKey: boolean
      geminiBaseURL: string | null
      geminiHome: string | null
      hasHostOAuthTokenInIsolatedHome: boolean
    }
    usesProviderKey: boolean
    prepareRan: boolean
    agentVersion: string | null
    authMethods: string[]
    modelState: {
      currentModelId: string | null
      availableModelIds: string[]
    }
    selectedModel: string | null
    setModelOk: boolean
    stopReason: string | null
    reply: string | null
    error?: string
  }

  async function runSession(input: {
    label: string
    invocation: Awaited<ReturnType<typeof resolveAcpLaunchInvocation>>
    cwd: string
    accountLogin: string
    preferredModel: string | null
    checkOAuthTokenFile: string | null
    expectedBaseURL: string | null
    expectedProviderKey: string | null
  }): Promise<SessionReceipt> {
    const { invocation, cwd } = input
    const childEnv = childEnvironmentView(invocation.env, strippedInherited, invocation.envToDelete)
    const args = [
      ...(invocation.prefixArgs ?? []),
      ...invocation.spec.args({ fullAccess: false, pluginDirs: [] })
    ]
    const receipt: SessionReceipt = {
      label: input.label,
      passed: false,
      accountLogin: input.accountLogin,
      command: invocation.command,
      args,
      envSummary: {
        hasGeminiApiKey: Boolean(invocation.env.GEMINI_API_KEY),
        geminiBaseURL: invocation.env.GOOGLE_GEMINI_BASE_URL ?? null,
        geminiHome: invocation.env.GEMINI_HOME ?? null,
        hasHostOAuthTokenInIsolatedHome: false
      },
      usesProviderKey: Boolean(
        input.expectedProviderKey && invocation.env.GEMINI_API_KEY === input.expectedProviderKey
      ),
      prepareRan: false,
      agentVersion: null,
      authMethods: [],
      modelState: { currentModelId: null, availableModelIds: [] },
      selectedModel: null,
      setModelOk: false,
      stopReason: null,
      reply: null
    }
    if (input.checkOAuthTokenFile) {
      receipt.envSummary.hasHostOAuthTokenInIsolatedHome = await readFile(
        input.checkOAuthTokenFile,
        'utf8'
      )
        .then(() => true)
        .catch(() => false)
    }
    const prepare = invocation.spec.account.prepare
    if (prepare) {
      await prepare(invocation.env, invocation.antigravityChatAuth)
      receipt.prepareRan = true
    }
    if (input.checkOAuthTokenFile) {
      receipt.envSummary.hasHostOAuthTokenInIsolatedHome = await readFile(
        input.checkOAuthTokenFile,
        'utf8'
      )
        .then(() => true)
        .catch(() => false)
    }
    const connection = createAcpAgentConnection(
      {
        command: invocation.command,
        args,
        cwd,
        env: childEnv,
        envToDelete: invocation.envToDelete
      },
      {
        onPermission: () => ({ outcome: { outcome: 'cancelled' } }),
        onRequest: () => {
          throw new Error('tool requests are disabled for the dual-session probe')
        }
      }
    )
    const chunks: string[] = []
    const unsubscribe = connection.subscribe((event) => {
      if (event.kind !== 'known') {
        return
      }
      const update = event.notification.update as {
        sessionUpdate?: string
        content?: { type?: string; text?: string }
      }
      if (
        update.sessionUpdate === 'agent_message_chunk' &&
        update.content?.type === 'text' &&
        typeof update.content.text === 'string'
      ) {
        chunks.push(update.content.text)
      }
    })
    const timer = setTimeout(() => {
      void connection.close(new Error(`${input.label} timed out after 90 seconds`))
    }, 90_000)
    try {
      const initialized = await connection.initialize()
      receipt.agentVersion = initialized.agentInfo?.version ?? null
      receipt.authMethods = (initialized.authMethods ?? []).map((method) => method.id)
      const started = await connection.start({ cwd, mcpServers: [] })
      const models = (
        started.response as {
          models?: { currentModelId?: string; availableModels?: { modelId: string }[] }
        }
      ).models
      receipt.modelState = {
        currentModelId: models?.currentModelId ?? null,
        availableModelIds: (models?.availableModels ?? []).map((model) => model.modelId)
      }
      const targetModel = input.preferredModel ?? models?.currentModelId ?? null
      if (targetModel) {
        await connection.setModel(targetModel)
        receipt.selectedModel = targetModel
        receipt.setModelOk = true
      }
      const response = await connection.prompt([
        { type: 'text', text: 'Reply with exactly OK. Do not use any tools.' }
      ])
      receipt.stopReason = response.stopReason
      receipt.reply = chunks.join('').trim()
      const baseURLMatches =
        input.expectedBaseURL === null ||
        (receipt.envSummary.geminiBaseURL === input.expectedBaseURL &&
          !receipt.envSummary.geminiBaseURL.includes('127.0.0.1'))
      const keyMatches = input.expectedProviderKey === null || receipt.usesProviderKey
      receipt.passed =
        response.stopReason === 'end_turn' &&
        receipt.reply === 'OK' &&
        baseURLMatches &&
        keyMatches &&
        (input.expectedProviderKey === null ||
          receipt.envSummary.hasHostOAuthTokenInIsolatedHome === false)
    } catch (error) {
      receipt.error = error instanceof Error ? error.message : String(error)
    } finally {
      clearTimeout(timer)
      unsubscribe()
      await connection.close().catch(() => false)
    }
    return receipt
  }

  let receipt: Record<string, unknown> = {}
  try {
    const googleHome = await temp('tavro-google-official-home-')
    await mkdir(join(googleHome, '.gemini', 'antigravity-cli'), { recursive: true })
    const copiedToken = join(googleHome, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
    await writeFile(
      copiedToken,
      await readFile(join(realHome, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'))
    )
    await chmod(copiedToken, 0o600)
    const googleCwd = await temp('tavro-google-official-cwd-')
    const googleData = await temp('tavro-google-official-data-')

    const googleInvocation = await resolveAcpLaunchInvocation(
      ANTIGRAVITY_LAUNCH_SPEC,
      antigravityHostAccountHome(googleHome),
      {
        resolveEnvironment: async () => cleanShell(googleHome),
        resolveCommandSettings: () => ({ antigravityChatAuth: { method: 'oauth-personal' } }),
        resolveCommand: () => agyPath,
        inheritedEnv: strippedInherited,
        dataDirectory: googleData
      }
    )

    const ccsHome = await temp('tavro-ccs-neon-home-')
    const ccsCwd = await temp('tavro-ccs-neon-cwd-')
    const ccsData = await temp('tavro-ccs-neon-data-')
    const ccsInvocation = await resolveAcpLaunchInvocation(
      ANTIGRAVITY_LAUNCH_SPEC,
      antigravityAgyTavroAccountHome(ccsData),
      {
        resolveEnvironment: async () => cleanShell(ccsHome),
        resolveCommandSettings: () => ({ antigravityChatAuth: { method: 'oauth-personal' } }),
        resolveCommand: () => agyPath,
        inheritedEnv: strippedInherited,
        dataDirectory: ccsData,
        ccSwitchRoute: cleanBinding
      }
    )

    const google = await runSession({
      label: 'google-official-new-session',
      invocation: googleInvocation,
      home: googleHome,
      cwd: googleCwd,
      accountLogin: 'copied original host OAuth login',
      preferredModel: null,
      checkOAuthTokenFile: copiedToken,
      expectedBaseURL: null,
      expectedProviderKey: null
    })
    const ccs = await runSession({
      label: 'ccs-neon-clean-new-session',
      invocation: ccsInvocation,
      home: ccsHome,
      cwd: ccsCwd,
      accountLogin: 'isolated key-only home (no Google token)',
      preferredModel: 'gemini-4-neon',
      checkOAuthTokenFile: join(
        ccsData,
        'antigravity-agy-chat',
        'antigravity-acp',
        'antigravity-oauth-token'
      ),
      expectedBaseURL: 'https://ps.air-outer.com',
      expectedProviderKey: cleanProvider.key
    })

    const googleUsesHostLogin =
      !google.envSummary.hasGeminiApiKey &&
      google.envSummary.geminiBaseURL === null &&
      google.args.length === 1 &&
      google.args[0] === 'acp'
    const ccsUsesDirectNative =
      ccs.envSummary.geminiBaseURL === 'https://ps.air-outer.com' &&
      ccs.usesProviderKey &&
      ccs.args.join(' ').includes('--gemini-dir') &&
      !ccs.envSummary.hasHostOAuthTokenInIsolatedHome

    receipt = {
      startedAt: new Date().toISOString(),
      agyPath,
      providerResolution: {
        cleanProvider: {
          baseURL: cleanProvider.baseURL,
          bearer: cleanProvider.bearer,
          customHeaderNames: Object.keys(cleanProvider.customHeaders ?? {}),
          nativeAgyGatewayBaseURL: nativeAgyGatewayBaseURL(cleanProvider) ?? null,
          launchEnvBaseURL: cleanLaunch.env.GOOGLE_GEMINI_BASE_URL,
          launchUsesProviderKey: cleanLaunch.env.GEMINI_API_KEY === cleanProvider.key
        },
        realProviders
      },
      sessions: { google, ccs },
      checks: {
        googleUsesHostLogin,
        ccsUsesDirectNative,
        otherProvidersStayOnBridge:
          realProviders.find((provider) => provider.name === 'agentroute')
            ?.nativeAgyGatewayBaseURL === null &&
          realProviders.find((provider) => provider.name === 'any')?.nativeAgyGatewayBaseURL ===
            null
      },
      passed: google.passed && ccs.passed && googleUsesHostLogin && ccsUsesDirectNative
    }
    const serialized = JSON.stringify(receipt, null, 2)
    const safe = serialized.split(cleanProvider.key).join('[redacted]')
    await writeFile(receiptPath, `${safe}\n`)
    console.log(safe)
    if (!receipt.passed) {
      process.exitCode = 1
    }
  } finally {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })))
  }
}

void main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
