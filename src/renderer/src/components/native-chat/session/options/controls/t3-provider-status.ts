// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9
// apps/web/src/components/settings/providerStatus.ts (MIT, Copyright 2026 T3 Tools Inc.)
import type { ProviderRateLimits } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import { isRateLimitRefreshFailedWithoutQuota } from './provider-source-account-quota'

export const PROVIDER_STATUS_STYLES = {
  disabled: {
    dot: 'bg-muted-foreground/50'
  },
  error: {
    dot: 'bg-destructive'
  },
  neutral: {
    dot: 'bg-muted-foreground'
  },
  ready: {
    dot: 'bg-emerald-400'
  },
  warning: {
    dot: 'bg-amber-400'
  }
} as const

export type ProviderStatusKey = keyof typeof PROVIDER_STATUS_STYLES

export function getCcSwitchSourceStatusKey(input: {
  provider?: CcSwitchProvider
  nativeAccount?: CcSwitchNativeAccount
  rateLimits?: ProviderRateLimits | null
}): ProviderStatusKey {
  if (input.provider) {
    if (input.provider.unavailableReason) {
      return 'disabled'
    }
    if (isRateLimitRefreshFailedWithoutQuota(input.rateLimits)) {
      return 'error'
    }
    return 'ready'
  }
  if (!input.nativeAccount) {
    return isRateLimitRefreshFailedWithoutQuota(input.rateLimits) ? 'error' : 'ready'
  }
  switch (input.nativeAccount.kind) {
    case 'signed-out':
      return 'warning'
    case 'unknown':
      return 'neutral'
    case 'account':
    case 'api-key':
      return isRateLimitRefreshFailedWithoutQuota(input.rateLimits) ? 'error' : 'ready'
  }
}
