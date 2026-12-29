import { getManagedAccountInlineLabel } from '../../../../../shared/agent-accounts/managed-account-display-names'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

export function placeholderQuotaReading(
  provider: ProviderRateLimits['provider']
): ProviderRateLimits {
  return {
    provider,
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null,
    status: 'idle'
  }
}

export type SystemDefaultQuotaIdentity = {
  email?: string | null
  providerAccountId?: string | null
  workspaceAccountId?: string | null
  organizationUuid?: string | null
}

export type QuotaManagedAccountIdentity = {
  id: string
  email: string
  displayName?: string
  managedHomeRuntime?: 'host' | 'wsl'
  managedAuthRuntime?: 'host' | 'wsl'
  providerAccountId?: string | null
  workspaceAccountId?: string | null
  organizationUuid?: string | null
}

function normalizeIdentityField(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

function normalizeIdentityEmail(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase()
  return trimmed ? trimmed : null
}

function identityFieldsAgree(left: string | null, right: string | null): boolean {
  return left !== null && right !== null && left === right
}

function identityFieldsConflict(left: string | null, right: string | null): boolean {
  return left !== null && right !== null && left !== right
}

export function accountDisplayLabel(
  account: QuotaManagedAccountIdentity | undefined,
  fallbackId: string,
  systemDefaultLabel: string,
  systemDefaultEmail?: string | null
): string {
  if (account) {
    return getManagedAccountInlineLabel(account)
  }
  if (
    fallbackId === HOST_SYSTEM_DEFAULT_USAGE_IDS.codex ||
    fallbackId === HOST_SYSTEM_DEFAULT_USAGE_IDS.claude
  ) {
    return systemDefaultEmail?.trim() || systemDefaultLabel
  }
  return fallbackId
}

export function findMatchingManagedAccountForSystemDefault(
  provider: 'codex' | 'claude',
  managedAccounts: readonly QuotaManagedAccountIdentity[],
  systemDefault: SystemDefaultQuotaIdentity | null | undefined
): QuotaManagedAccountIdentity | undefined {
  if (!systemDefault) {
    return undefined
  }
  const hostAccounts = managedAccounts.filter(
    (account) => account.managedHomeRuntime !== 'wsl' && account.managedAuthRuntime !== 'wsl'
  )
  if (hostAccounts.length === 0) {
    return undefined
  }
  const sysEmail = normalizeIdentityEmail(systemDefault.email)
  if (provider === 'codex') {
    const sysProvider = normalizeIdentityField(systemDefault.providerAccountId)
    const sysWorkspace = normalizeIdentityField(systemDefault.workspaceAccountId)
    if (sysProvider || sysWorkspace) {
      return hostAccounts.find((account) => {
        const accProvider = normalizeIdentityField(account.providerAccountId)
        const accWorkspace = normalizeIdentityField(account.workspaceAccountId)
        if (
          identityFieldsConflict(sysProvider, accProvider) ||
          identityFieldsConflict(sysWorkspace, accWorkspace)
        ) {
          return false
        }
        return (
          identityFieldsAgree(sysProvider, accProvider) ||
          identityFieldsAgree(sysWorkspace, accWorkspace) ||
          (!sysWorkspace && !accProvider && identityFieldsAgree(sysProvider, accWorkspace)) ||
          (!sysProvider && !accWorkspace && identityFieldsAgree(sysWorkspace, accProvider))
        )
      })
    }
    if (sysEmail) {
      const sameEmail = hostAccounts.filter(
        (account) => normalizeIdentityEmail(account.email) === sysEmail
      )
      return sameEmail.length === 1 ? sameEmail[0] : undefined
    }
    return undefined
  }

  const sysOrg = normalizeIdentityField(systemDefault.organizationUuid)
  if (sysOrg) {
    return hostAccounts.find((account) => {
      const accOrg = normalizeIdentityField(account.organizationUuid)
      const accEmail = normalizeIdentityEmail(account.email)
      return !identityFieldsConflict(sysEmail, accEmail) && identityFieldsAgree(sysOrg, accOrg)
    })
  }
  if (sysEmail) {
    const sameEmail = hostAccounts.filter(
      (account) => normalizeIdentityEmail(account.email) === sysEmail
    )
    return sameEmail.length === 1 ? sameEmail[0] : undefined
  }
  return undefined
}
