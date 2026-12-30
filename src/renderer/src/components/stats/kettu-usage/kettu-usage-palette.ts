import { getIntlLocale } from '@/i18n/i18n'
import type { UsageProviderId } from '../usage-overview-types'

export const KETTU_PROVIDER_ORDER: readonly UsageProviderId[] = [
  'claude',
  'codex',
  'opencode',
  'muse',
  'antigravity'
]

export const KETTU_PROVIDER_LABELS: Record<UsageProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  opencode: 'OpenCode',
  muse: 'Muse',
  antigravity: 'Antigravity'
}

export const KETTU_PROVIDER_COLORS: Record<UsageProviderId, string> = {
  claude: 'var(--kettu-series-2)',
  codex: 'var(--kettu-series-1)',
  opencode: 'var(--kettu-series-3)',
  muse: 'var(--kettu-series-4)',
  antigravity: 'var(--kettu-series-5)'
}

export const KETTU_DONUT_PALETTE = [
  'var(--kettu-series-1)',
  'var(--kettu-series-2)',
  'var(--kettu-series-3)',
  'var(--kettu-series-4)',
  'var(--kettu-series-5)',
  'var(--kettu-series-6)'
] as const

export const KETTU_TOKEN_PART_COLORS = {
  cacheRead: 'var(--kettu-series-1)',
  cacheWrite: 'var(--kettu-series-4)',
  input: 'var(--kettu-series-3)',
  output: 'var(--kettu-series-2)'
} as const

export function donutColorAt(index: number): string {
  return KETTU_DONUT_PALETTE[index % KETTU_DONUT_PALETTE.length]!
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value) || value === 0) {
    return '0'
  }
  const abs = Math.abs(value)
  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 1 : 2)}B`
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toFixed(abs >= 10_000 ? 1 : 1)}K`
  }
  return Math.round(value).toLocaleString(getIntlLocale())
}

export function splitCompactNumber(formatted: string): { num: string; unit: string | null } {
  const match = /^([0-9.,]+)\s*([^\d.,\s].*)$/.exec(formatted.trim())
  return match ? { num: match[1]!, unit: match[2]! } : { num: formatted, unit: null }
}

export function formatShortUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—'
  }
  if (value === 0) {
    return '$0.00'
  }
  if (value < 0.01) {
    return '<$0.01'
  }
  if (value >= 1000) {
    return `$${value.toLocaleString(getIntlLocale(), { maximumFractionDigits: 0 })}`
  }
  return `$${value.toFixed(2)}`
}

export function formatDeltaPercent(delta: number | null): string | null {
  if (delta === null || !Number.isFinite(delta)) {
    return null
  }
  const rounded = Math.round(delta * 100)
  if (rounded === 0) {
    return '0%'
  }
  return `${rounded > 0 ? '+' : ''}${rounded}%`
}
