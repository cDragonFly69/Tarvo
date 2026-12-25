import type { NetworkMonitorAgentId } from '../../../shared/security/network-monitor-types'

export const NETWORK_MONITOR_AGENT_ORDER: readonly NetworkMonitorAgentId[] = [
  'tavro',
  'claude',
  'codex',
  'grok',
  'antigravity',
  'deepseek',
  'zcode',
  'cursor',
  'other'
]

const SOURCE_LABELS: Record<NetworkMonitorAgentId, string> = {
  tavro: 'Tavro',
  claude: 'Claude',
  codex: 'Codex',
  grok: 'Grok',
  antigravity: 'Antigravity',
  deepseek: 'DeepSeek',
  zcode: 'ZCode',
  cursor: 'Cursor',
  other: ''
}

export function defaultSourceLabel(agent: NetworkMonitorAgentId): string {
  return SOURCE_LABELS[agent]
}

export function normalizeMonitorAgent(agent: string | undefined): NetworkMonitorAgentId {
  const value = agent?.trim().toLowerCase() ?? ''
  if (value === 'app' || value.includes('tavro')) {
    return 'tavro'
  }
  if (value.includes('claude')) {
    return 'claude'
  }
  if (value === 'dsb' || value.includes('deepseek') || value.includes('dsh')) {
    return 'deepseek'
  }
  if (value.includes('codex') || value.includes('openai')) {
    return 'codex'
  }
  if (value.includes('antigravity') || value.includes('gemini')) {
    return 'antigravity'
  }
  if (value.includes('grok') || value.includes('xai')) {
    return 'grok'
  }
  if (value.includes('zcode') || value.includes('zhipu') || value === 'zai') {
    return 'zcode'
  }
  if (value.includes('cursor')) {
    return 'cursor'
  }
  return 'other'
}
