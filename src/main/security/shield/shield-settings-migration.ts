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

/** Auto-pairs `enabled` and `isolationTier` when a partial patch supplies only one of them, and merges into `current`. */
export function mergeShieldSettingsPatch(
  current: ShieldSettings,
  patch: Partial<ShieldSettings>
): ShieldSettings {
  const normalized: Partial<ShieldSettings> =
    patch.enabled !== undefined && patch.isolationTier === undefined
      ? { ...patch, isolationTier: patch.enabled ? 'seatbelt-standard' : 'off' }
      : patch.isolationTier !== undefined && patch.enabled === undefined
        ? { ...patch, enabled: patch.isolationTier !== 'off' }
        : patch
  const version = normalized.isolationDefaultVersion ?? current.isolationDefaultVersion ?? 0
  return migrateLegacyIsolationDefault(
    shieldSettingsSchema.parse({
      ...current,
      ...normalized,
      isolationDefaultVersion: Math.max(version, DEFAULT_ISOLATION_DEFAULT_VERSION),
      nodes: normalized.nodes ? normalized.nodes.map((n) => ({ ...n })) : current.nodes,
      bindings: normalized.bindings ? normalized.bindings.map((b) => ({ ...b })) : current.bindings
    })
  )
}

/**
 * Migrates legacy settings to v2 (default-on lightweight host protection, no VM isolation):
 * - Strips deprecated fields such as `autoStopVmOnClose`.
 * - Upgrades pre-v2 records where `!enabled || isolationTier === 'off' || isolationTier === 'vm-isolation'`
 *   to v2 default-on while preserving all `nodes` and `bindings`.
 * - Enforces mutual consistency between `enabled` and `isolationTier` at `isolationDefaultVersion >= 2`
 *   while strictly respecting an explicit user opt-out.
 */
export function migrateLegacyIsolationDefault(
  raw: z.infer<typeof shieldSettingsSchema>
): ShieldSettings {
  const { autoStopVmOnClose: _deprecated, ...rest } = raw
  const version = rest.isolationDefaultVersion ?? 0
  const isLegacyVm = rest.isolationTier === 'vm-isolation'

  if (version < DEFAULT_ISOLATION_DEFAULT_VERSION) {
    if (!rest.enabled || rest.isolationTier === 'off' || isLegacyVm) {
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
      enabled: true,
      isolationTier: 'seatbelt-standard',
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

  const isOff = !rest.enabled || rest.isolationTier === 'off'
  return {
    ...rest,
    enabled: !isOff,
    isolationTier: isOff ? 'off' : 'seatbelt-standard',
    isolationDefaultVersion: version
  }
}
