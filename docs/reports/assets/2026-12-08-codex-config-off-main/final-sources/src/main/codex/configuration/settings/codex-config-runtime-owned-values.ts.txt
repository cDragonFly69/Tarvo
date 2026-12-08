import {
  applyCodexDaemonOverride,
  codexDaemonSocketPathExceedsLimit
} from '../shared-server/codex-daemon-socket-path-guard'
import {
  applyCodexSharedSqliteHome,
  readCodexSharedSqliteHome
} from '../toml/config-toml-shared-sqlite-home'
import { readHostCodexManagedHomeMarker } from '../../../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { applyManagedCodexOAuthConfig } from './codex-managed-oauth-config'

/** Classifies an already-authorized mirror target on the config worker; never grants access. */
export function hasCodexManagedAccountMarker(home: string): boolean {
  try {
    const marker = readHostCodexManagedHomeMarker(home)
    if (!marker.isFile || !marker.contents.trim()) {
      throw new Error('Managed Codex home ownership marker is invalid.')
    }
    return true
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

/**
 * Values the managed home owns: never mirrored from, or promoted to, the user's own config.
 * The shared sqlite_home line belongs to the history link pass; a mirror only carries it forward.
 */
export function applyRuntimeOwnedConfig(
  config: string,
  runtimeHomePath: string,
  previousConfig: string | null
): string {
  return applyMeasuredRuntimeOwnedConfig(
    config,
    runtimeHomePath,
    previousConfig,
    codexDaemonSocketPathExceedsLimit(runtimeHomePath)
  )
}

/** `applyRuntimeOwnedConfig` for a caller that already measured the home's daemon socket path. */
export function applyMeasuredRuntimeOwnedConfig(
  config: string,
  runtimeHomePath: string,
  previousConfig: string | null,
  daemonSocketPathExceedsLimit: boolean
): string {
  const accountConfig = hasCodexManagedAccountMarker(runtimeHomePath)
    ? applyManagedCodexOAuthConfig(config)
    : config
  return applyCodexSharedSqliteHome(
    applyCodexDaemonOverride(accountConfig, runtimeHomePath, daemonSocketPathExceedsLimit),
    readCodexSharedSqliteHome(previousConfig ?? '')
  )
}
