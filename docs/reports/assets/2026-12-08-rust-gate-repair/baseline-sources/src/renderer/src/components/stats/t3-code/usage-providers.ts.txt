// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.
import type { UsageProviderKind } from './usage-view-types'

type UsageMetric = 'cost' | 'tokens' | 'limits'

type UsageProviderPresentation = {
  readonly label: string
  readonly color: string
  readonly driverKind: UsageProviderKind
}

export const PROVIDER_PRESENTATION = {
  codex: {
    label: 'Codex',
    color: 'var(--foreground)',
    driverKind: 'codex'
  },
  claude: {
    label: 'Claude Code',
    color: '#d97757',
    driverKind: 'claude'
  },
  grok: {
    label: 'Grok Build',
    color: 'color-mix(in oklab, var(--foreground) 72%, var(--background))',
    driverKind: 'grok'
  },
  cursor: { label: 'Cursor', color: '#8b8b8b', driverKind: 'cursor' },
  opencode: {
    label: 'OpenCode',
    color: '#5b9bbd',
    driverKind: 'opencode'
  },
  antigravity: {
    label: 'Antigravity',
    color: '#8c7bd1',
    driverKind: 'antigravity'
  },
  pi: {
    label: 'Pi',
    color: '#4d9f8a',
    driverKind: 'pi'
  },
  muse: {
    label: 'Muse Code',
    color: '#0866ff',
    driverKind: 'muse'
  }
} satisfies Record<UsageProviderKind, UsageProviderPresentation>

export const PROVIDER_ORDER = Object.keys(PROVIDER_PRESENTATION) as UsageProviderKind[]

export function providersWithUsage(
  totals: readonly {
    readonly provider: UsageProviderKind
    readonly costUsd: number
    readonly totalTokens: number
    readonly records?: number
  }[]
): readonly UsageProviderKind[] {
  const active = new Set(
    totals
      .filter((entry) => entry.totalTokens > 0 || entry.costUsd > 0 || (entry.records ?? 0) > 0)
      .map((entry) => entry.provider)
  )
  return PROVIDER_ORDER.filter((provider) => active.has(provider))
}

export function rankProvidersByMetric(
  providers: readonly UsageProviderKind[],
  totals: readonly {
    readonly provider: UsageProviderKind
    readonly costUsd: number
    readonly totalTokens: number
  }[],
  metric: UsageMetric
): readonly UsageProviderKind[] {
  const field = metric === 'cost' ? 'costUsd' : 'totalTokens'
  const value = (provider: UsageProviderKind) =>
    totals.find((entry) => entry.provider === provider)?.[field] ?? 0
  return providers.toSorted((left, right) => value(right) - value(left))
}
