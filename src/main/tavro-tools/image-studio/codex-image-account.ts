import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { processEnvWithoutAgentSession } from '../../../shared/agent-launch/startup/parent-agent-session-env'
import type { ImageStudioAccount } from '../../../shared/tavro-tools/image-studio-contract'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { resolveCodexCommandForSpawn } from '../../codex-cli/command'
import { withCliRuntimeOnPathAsync } from '../../../shared/shell/command-resolution/node-cli-command-async-resolution'
import {
  openCodexAppServerConnection,
  type CodexAppServerLaunch
} from '../../codex/app-server/codex-app-server-connection'
import type { CodexAppServerConnection } from '../../codex/app-server/codex-app-server-connection-types'
import { imageFailureDetail, studioAccountName } from './image-studio-account-identity'
import { studioCodexAccountHome, type StudioCodexAccount } from './image-studio-accounts'

const READ_ACCOUNT = lazyZodSchema(() =>
  z.object({
    account: z
      .object({
        type: z.string(),
        email: z.string().nullable().optional(),
        planType: z.string().optional()
      })
      .nullable()
  })
)
const FEATURE_LIST = lazyZodSchema(() =>
  z.object({
    data: z.array(z.object({ name: z.string(), enabled: z.boolean() })),
    nextCursor: z.string().nullable().optional()
  })
)
const ACCOUNT_RPC_TIMEOUT_MS = 12_000
const ISOLATION_OVERRIDES = [
  '-c',
  'model_provider="openai"',
  '-c',
  'chatgpt_base_url="https://chatgpt.com/backend-api/"',
  '-c',
  'features.plugins=false',
  '-c',
  'features.hooks=false',
  '-c',
  'features.shell_tool=false',
  '-c',
  'features.view_image=false',
  '-c',
  'features.apps=false',
  '-c',
  'features.multi_agent=false',
  '-c',
  'features.multi_agent_v2=false',
  '-c',
  'mcp_servers={}',
  '-c',
  'web_search="disabled"'
]

export async function prepareStudioCodexLaunch(
  account: StudioCodexAccount,
  settings: GlobalSettings,
  cwd: string
): Promise<{ launch: CodexAppServerLaunch; home: string }> {
  const home = await studioCodexAccountHome(account, settings)
  const command = await resolveCodexCommandForSpawn()
  const env = Object.fromEntries(
    Object.entries(
      await withCliRuntimeOnPathAsync(command, {
        ...processEnvWithoutAgentSession(),
        CODEX_HOME: home
      })
    ).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
  return {
    home,
    launch: {
      command,
      cwd,
      env,
      args: [...ISOLATION_OVERRIDES, 'app-server'],
      envToDelete: [
        'OPENAI_API_KEY',
        'CODEX_API_KEY',
        'OPENAI_BASE_URL',
        'OPENAI_API_BASE',
        'CODEX_OPENAI_BASE_URL',
        'CODEX_CHATGPT_BASE_URL'
      ]
    }
  }
}

export async function readStudioAccount(
  account: StudioCodexAccount,
  connection: Pick<CodexAppServerConnection, 'request'>
): Promise<ImageStudioAccount> {
  const report = { id: account.id, name: studioAccountName(account), source: account.source }
  const { account: observed } = READ_ACCOUNT.parse(
    await connection.request(
      'account/read',
      { refreshToken: false },
      { timeoutMs: ACCOUNT_RPC_TIMEOUT_MS }
    )
  )
  if (!observed) {
    return { ...report, plan: null, ready: false, reason: '请在 Tavro 完成 Codex 登录。' }
  }
  if (
    observed.type !== 'chatgpt' ||
    observed.email?.trim().toLowerCase() !== account.email.trim().toLowerCase()
  ) {
    return {
      ...report,
      plan: observed.planType ?? null,
      ready: false,
      reason: 'Codex 返回的登录身份与所选 Tavro 账号不一致。'
    }
  }
  return { ...report, plan: observed.planType ?? null, ready: true }
}

export async function requireStudioImageGeneration(
  connection: Pick<CodexAppServerConnection, 'request'>
): Promise<void> {
  let cursor: string | undefined
  const visited = new Set<string>()
  do {
    const page = FEATURE_LIST.parse(
      await connection.request(
        'experimentalFeature/list',
        { limit: 100, cursor },
        { timeoutMs: ACCOUNT_RPC_TIMEOUT_MS }
      )
    )
    const image = page.data.find((feature) => feature.name === 'image_generation')
    if (image?.enabled) {
      return
    }
    if (image || !page.nextCursor || visited.has(page.nextCursor)) {
      break
    }
    cursor = page.nextCursor
    visited.add(cursor)
  } while (visited.size < 4)
  throw new Error('当前 Codex 未启用原生图片生成。可以切换账号，或使用支持生图的 API。')
}

export async function probeStudioAccount(
  account: StudioCodexAccount,
  settings: GlobalSettings,
  cwd: string
): Promise<ImageStudioAccount> {
  try {
    const { launch } = await prepareStudioCodexLaunch(account, settings, cwd)
    const connection = await openCodexAppServerConnection(launch)
    try {
      return await readStudioAccount(account, connection)
    } finally {
      await connection.close()
    }
  } catch (error) {
    return {
      id: account.id,
      name: studioAccountName(account),
      source: account.source,
      plan: null,
      ready: false,
      reason: imageFailureDetail(error)
    }
  }
}
