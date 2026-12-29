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

export const shieldSettingsSchema = lazyZodSchema(() =>
  z
    .object({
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
    .strict()
)

export const DEFAULT_ISOLATION_DEFAULT_VERSION = SHIELD_ISOLATION_DEFAULT_VERSION

/**
 * One-time normalization for records written by builds that enabled blocking isolation by default.
 * Only unversioned records that still match the old default move to transparent observation; an
 * explicit user choice is preserved, and the version marker keeps later reads stable.
 */
export function migrateLegacyIsolationDefault(
  settings: z.infer<typeof shieldSettingsSchema>
): ShieldSettings {
  const autoStopVmOnClose = settings.autoStopVmOnClose ?? true
  if (settings.isolationDefaultVersion !== undefined) {
    return { ...settings, autoStopVmOnClose }
  }
  const isLegacyDefault =
    settings.enabled &&
    settings.isolationTier === 'seatbelt-standard' &&
    settings.nodes.length === 0 &&
    settings.bindings.length === 0
  return {
    ...settings,
    autoStopVmOnClose,
    isolationDefaultVersion: DEFAULT_ISOLATION_DEFAULT_VERSION,
    ...(isLegacyDefault
      ? {
          enabled: false,
          isolationTier: 'off' as const,
          killSwitchEnabled: false,
          blockOnExitDrift: false
        }
      : {})
  }
}
