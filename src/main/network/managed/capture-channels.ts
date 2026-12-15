import type { NetworkSource } from '../../../shared/network/managed-network'

export type CaptureChannelKey =
  | 'app'
  | 'browser'
  | 'claude'
  | 'executor'
  | 'agy'
  | 'codex'
  | 'deepseek'
  | 'gemini'
  | 'opencode'
  | 'zhipu'
  | 'openai'
  | 'claude-deepseek'
  | 'claude-zhipu'
  | 'claude-openai'
  | 'claude-agy'
  | 'agent-claude'

export type CaptureChannel = {
  key: CaptureChannelKey
  source: NetworkSource
  processName?: string
  ephemeral?: boolean
}

/** Every channel gets its own loopback proxy port so metadata does not rely on sniffing payloads. */
export const CAPTURE_CHANNELS: readonly CaptureChannel[] = [
  { key: 'app', source: 'app' },
  { key: 'browser', source: 'browser' },
  { key: 'claude', source: 'claude' },
  { key: 'executor', source: 'executor' },
  { key: 'claude-deepseek', source: 'claude', processName: 'DeepSeek' },
  { key: 'claude-zhipu', source: 'claude', processName: 'Zhipu' },
  { key: 'claude-openai', source: 'claude', processName: 'OpenAI' },
  { key: 'claude-agy', source: 'claude', processName: 'agy' },
  { key: 'agent-claude', source: 'executor', processName: 'Claude' },
  { key: 'agy', source: 'executor', processName: 'agy' },
  { key: 'codex', source: 'executor', processName: 'Codex' },
  { key: 'deepseek', source: 'executor', processName: 'DeepSeek' },
  { key: 'gemini', source: 'executor', processName: 'Gemini' },
  { key: 'opencode', source: 'executor', processName: 'OpenCode' },
  { key: 'zhipu', source: 'executor', processName: 'Zhipu' },
  { key: 'openai', source: 'executor', processName: 'OpenAI' }
]

const byKey = new Map(CAPTURE_CHANNELS.map((channel) => [channel.key, channel]))

export function captureChannel(key: CaptureChannelKey): CaptureChannel {
  return byKey.get(key)!
}

export function isCaptureChannelKey(value: string): value is CaptureChannelKey {
  return byKey.has(value as CaptureChannelKey)
}

const PATH_CHANNELS: readonly [RegExp, CaptureChannelKey][] = [
  [/(^|[/\\])claude(?:-code)?(?:[/\\.-]|$)|@anthropic-ai[/\\]claude-code/i, 'claude'],
  [/(^|[/\\])codex(?:[/\\.-]|$)|@openai[/\\]codex/i, 'codex'],
  [/(^|[/\\])agy(?:[/\\.-]|$)|antigravity/i, 'agy'],
  [/(^|[/\\])(?:dsh|dsh-tui|deepseek)(?:[/\\.-]|$)|@deepseek-ai[/\\]/i, 'deepseek'],
  [/(^|[/\\])gemini(?:[/\\.-]|$)|@google[/\\]gemini/i, 'gemini'],
  [/(^|[/\\])opencode(?:2)?(?:[/\\.-]|$)/i, 'opencode'],
  [/(^|[/\\])zcode(?:[/\\.-]|$)/i, 'zhipu']
]

const AGENT_CHANNELS: Readonly<Record<string, CaptureChannelKey>> = {
  claude: 'claude',
  'claude-agent-teams': 'claude',
  openclaude: 'claude',
  codex: 'codex',
  'codex-cli': 'codex',
  antigravity: 'agy',
  agy: 'agy',
  dsh: 'deepseek',
  'dsh-tui': 'deepseek',
  deepseek: 'deepseek',
  'deepseek-harness': 'deepseek',
  gemini: 'gemini',
  'gemini-cli': 'gemini',
  opencode: 'opencode',
  opencode2: 'opencode',
  zcode: 'zhipu',
  zai: 'zhipu'
}

const COMMAND_CHANNELS: Readonly<Record<string, CaptureChannelKey>> = {
  claude: 'claude',
  'claude-code': 'claude',
  codex: 'codex',
  agy: 'agy',
  antigravity: 'agy',
  dsh: 'deepseek',
  'dsh-tui': 'deepseek',
  deepseek: 'deepseek',
  'deepseek-harness': 'deepseek',
  gemini: 'gemini',
  opencode: 'opencode',
  zcode: 'zhipu'
}

function commandBasename(value: string | undefined): string {
  const token = value?.trim().split(/\s+/)[0] ?? ''
  const basename =
    token
      .replace(/^["']|["']$/g, '')
      .split(/[\\/]/)
      .pop() ?? ''
  return basename
    .toLowerCase()
    .replace(/\.(?:exe|cmd|bat|ps1)$/i, '')
    .replace(/\.(?:js|mjs|cjs)$/i, '')
}

export function captureChannelForAgent(
  agent: string | undefined,
  command?: string,
  args: readonly string[] = []
): CaptureChannelKey {
  const normalizedAgent = agent?.trim().toLowerCase()
  if (normalizedAgent && AGENT_CHANNELS[normalizedAgent]) {
    return AGENT_CHANNELS[normalizedAgent]!
  }
  for (const token of [command, ...args]) {
    const name = commandBasename(token)
    if (name && COMMAND_CHANNELS[name]) {
      return COMMAND_CHANNELS[name]!
    }
  }
  for (const token of [command, ...args]) {
    const value = token?.trim()
    if (!value || !/[\\/]/.test(value)) {
      continue
    }
    for (const [pattern, channel] of PATH_CHANNELS) {
      if (pattern.test(value)) {
        return channel
      }
    }
  }
  return 'executor'
}

const HOST_CHANNELS: readonly [RegExp, CaptureChannelKey][] = [
  [/(^|\.)deepseek\.com$/, 'deepseek'],
  [/(^|\.)(bigmodel\.cn|z\.ai)$/, 'zhipu'],
  [/(^|\.)(openai\.com|chatgpt\.com)$/, 'openai'],
  [/(^|\.)(googleapis\.com|google\.com)$/, 'agy'],
  [/(^|\.)(anthropic\.com|claude\.ai)$/, 'claude']
]

function providerHost(value: string | undefined): string {
  if (!value) {
    return ''
  }
  try {
    return new URL(value).hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return ''
  }
}

function providerDisplayChannel(provider: { app?: string; baseURL?: string }): CaptureChannelKey {
  const host = providerHost(provider.baseURL)
  for (const [pattern, channel] of HOST_CHANNELS) {
    if (host && pattern.test(host)) {
      return channel
    }
  }
  switch (provider.app?.toLowerCase()) {
    case 'claude':
      return 'claude'
    case 'codex':
      return 'codex'
    case 'antigravity':
    case 'gemini':
      return 'agy'
    default:
      return 'executor'
  }
}

/** Routing source follows provider.app/managed policy; host heuristics only choose the display label. */
export function captureChannelForProvider(
  provider: { app?: string; baseURL?: string },
  options: { claudeRoute?: boolean } = {}
): CaptureChannelKey {
  const label = providerDisplayChannel(provider)
  const claudeRoute = options.claudeRoute ?? provider.app?.toLowerCase() === 'claude'
  if (claudeRoute) {
    switch (label) {
      case 'deepseek':
        return 'claude-deepseek'
      case 'zhipu':
        return 'claude-zhipu'
      case 'openai':
        return 'claude-openai'
      case 'agy':
        return 'claude-agy'
      default:
        return 'claude'
    }
  }
  switch (label) {
    case 'claude':
      return 'agent-claude'
    case 'codex':
      return 'codex'
    case 'deepseek':
      return 'deepseek'
    case 'zhipu':
      return 'zhipu'
    case 'openai':
      return 'openai'
    case 'agy':
      return 'agy'
    case 'gemini':
      return 'gemini'
    case 'opencode':
      return 'opencode'
    default:
      return provider.app?.toLowerCase() === 'codex'
        ? 'codex'
        : provider.app?.toLowerCase() === 'antigravity'
          ? 'agy'
          : 'executor'
  }
}

const DISPLAY_PROCESS_NAMES: Readonly<Record<string, string>> = {
  agy: 'agy',
  'antigravity-helper': 'agy',
  claude: 'Claude',
  codex: 'Codex',
  dsh: 'DeepSeek',
  'dsh-tui': 'DeepSeek',
  deepseek: 'DeepSeek',
  gemini: 'Gemini',
  opencode: 'OpenCode',
  zcode: 'Zhipu'
}

/** Keeps only a bounded executable basename; command arguments can carry prompts or tokens. */
export function displayProcessName(executable: string | undefined): string | undefined {
  const basename = commandBasename(executable)
  if (!basename) {
    return undefined
  }
  const mapped = DISPLAY_PROCESS_NAMES[basename]
  if (mapped) {
    return mapped
  }
  return basename.replace(/[^a-z0-9._-]/g, '').slice(0, 48) || undefined
}
