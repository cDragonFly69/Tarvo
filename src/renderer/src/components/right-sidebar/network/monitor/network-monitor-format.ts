import type { NetworkMonitorAgentId } from '../../../../../../shared/security/network-monitor-types'

export const NETWORK_AGENT_LABELS: Record<NetworkMonitorAgentId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  grok: 'Grok',
  cursor: 'Cursor',
  deepseek: 'DeepSeek',
  other: '其他服务'
}

export function formatTrafficBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '还没有联网'
  }
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${Math.round(bytes)} B`
}

export function formatTrafficSubtitle(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '还没有联网'
  }
  return `流量 ${formatTrafficBytes(bytes)}`
}
