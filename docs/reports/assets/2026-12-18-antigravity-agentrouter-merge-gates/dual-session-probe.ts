import { readFile } from 'node:fs/promises'
import type { resolveAcpLaunchInvocation } from '../../../../src/main/acp/launch/acp-structured-launch-resolution'
import { childEnvironmentView } from '../../../../src/main/acp/launch/acp-structured-launch-skill-roots'
import { createAcpAgentConnection } from '../../../../src/main/acp/process/acp-agent-connection'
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

export async function runSession(
  strippedInherited: NodeJS.ProcessEnv,
  input: {
    label: string
    invocation: Awaited<ReturnType<typeof resolveAcpLaunchInvocation>>
    cwd: string
    accountLogin: string
    preferredModel: string | null
    checkOAuthTokenFile: string | null
    expectedBaseURL: string | null
    expectedProviderKey: string | null
  }
): Promise<SessionReceipt> {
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
