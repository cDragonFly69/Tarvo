import { z } from 'zod'
import {
  SHIELD_ISOLATION_DEFAULT_VERSION,
  type ShieldSettings
} from '../../../shared/security/shield-types'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

export const shieldProxyNodeSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(128),
    name: z.string().min(1).max(128),
    protocol: z.enum(['socks5', 'http', 'https']),
    host: z.string().min(1).max(255),
    port: z.number().int().min(1).max(65535),
    username: z.string().max(256).optional(),
    password: z.string().max(512).optional(),
    regionLabel: z.string().max(128).optional(),
    timezone: z.string().max(128).optional()
  })
)

export const shieldAccountBindingSchema = lazyZodSchema(() =>
  z.object({
    agent: z.string().min(1).max(64),
    accountKey: z.string().min(1).max(256),
    nodeId: z.string().min(1).max(128),
    trustedExitIp: z.string().max(64).optional(),
    trustedCountry: z.string().max(16).optional(),
    trustedTimezone: z.string().max(128).optional(),
    trustedAt: z.number().int().nonnegative().optional()
  })
)

// Accepts legacy fields (`vm-isolation`, `autoStopVmOnClose`) and strips unknown keys so upgrades
// never drop existing `nodes` or `bindings`.
export const shieldSettingsSchema = lazyZodSchema(() =>
  z.object({
    enabled: z.boolean(),
    isolationTier: z.enum(['off', 'seatbelt-standard', 'vm-isolation']),
    killSwitchEnabled: z.boolean(),
    blockOnExitDrift: z.boolean(),
    scrubEnvironment: z.boolean(),
    blockPersonalPrivacyPaths: z.boolean(),
    autoStopVmOnClose: z.boolean().optional(),
    nodes: z.array(shieldProxyNodeSchema),
    bindings: z.array(shieldAccountBindingSchema),
    isolationDefaultVersion: z.number().int().nonnegative().optional()
  })
)

export const DEFAULT_ISOLATION_DEFAULT_VERSION = SHIELD_ISOLATION_DEFAULT_VERSION

/**
 * Migrates legacy settings to v2 (default-on lightweight host protection, no VM isolation):
 * - Strips deprecated fields such as `autoStopVmOnClose`.
 * - Upgrades `vm-isolation` to `enabled: true, isolationTier: 'seatbelt-standard'`.
 * - Upgrades pre-v2 records that were previously default-off (`enabled: false && isolationTier === 'off'`)
 *   or `vm-isolation` to v2 default-on while preserving all `nodes` and `bindings`.
 * - Strictly respects an explicit user opt-out recorded at `isolationDefaultVersion >= 2`.
 */
export function migrateLegacyIsolationDefault(
  raw: z.infer<typeof shieldSettingsSchema>
): ShieldSettings {
  const { autoStopVmOnClose: _deprecated, ...rest } = raw
  const version = rest.isolationDefaultVersion ?? 0
  const isLegacyVm = rest.isolationTier === 'vm-isolation'

  if (version < DEFAULT_ISOLATION_DEFAULT_VERSION) {
    const isLegacyOff = !rest.enabled && rest.isolationTier === 'off'
    if (isLegacyOff || isLegacyVm) {
      return {
        ...rest,
        enabled: true,
        isolationTier: 'seatbelt-standard',
        killSwitchEnabled: true,
        blockOnExitDrift: true,
        isolationDefaultVersion: DEFAULT_ISOLATION_DEFAULT_VERSION
      }
    }
    return {
      ...rest,
      isolationTier: rest.isolationTier === 'off' ? 'off' : 'seatbelt-standard',
      isolationDefaultVersion: DEFAULT_ISOLATION_DEFAULT_VERSION
    }
  }

  if (isLegacyVm) {
    return {
      ...rest,
      enabled: true,
      isolationTier: 'seatbelt-standard',
      isolationDefaultVersion: version
    }
  }

  return {
    ...rest,
    isolationTier: rest.isolationTier === 'off' ? 'off' : 'seatbelt-standard',
    isolationDefaultVersion: version
  }
}
