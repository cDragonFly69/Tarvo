import { z } from 'zod'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ShieldLaunch } from './shield-types'
import { wrapSpawnWithShield } from './shield-seatbelt-profile'

export const shieldContext = new AsyncLocalStorage<ShieldLaunch>()
const DAEMON_KEY = 'TAVRO_INTERNAL_SHIELD_LAUNCH'

export function shieldDaemonEnvironment(env?: Record<string, string>, deleted?: readonly string[]) {
  const launch = shieldContext.getStore()
  if (env?.[DAEMON_KEY] !== undefined || (launch && deleted?.includes(DAEMON_KEY))) {
    throw new Error('Reserved Shield environment key')
  }
  if (!launch) {
    return env
  }
  return { ...env, [DAEMON_KEY]: JSON.stringify(launch) }
}

function decodeLaunch(value: string): ShieldLaunch {
  const launch = z
    .strictObject({
      provider: z.enum(['claude', 'codex', 'antigravity', 'dsh', 'acp']).optional(),
      endpoint: z.string().optional(),
      timezone: z.string().optional(),
      extraAllowedEnvKeys: z.array(z.string()).optional(),
      vm: z
        .strictObject({
          host: z.string().startsWith('unix:///'),
          name: z.string(),
          workspace: z.string().min(1),
          profile: z.string().min(1)
        })
        .optional(),
      policy: z.strictObject({
        isolationTier: z.literal('vm-isolation').optional(),
        vmProfile: z.string().optional(),
        tier: z.enum(['standard', 'privacy-shield', 'container']),
        killSwitchEnabled: z.boolean(),
        driftGuardEnabled: z.boolean(),
        scrubEnvironment: z.boolean().optional(),
        blockPersonalPrivacyPaths: z.boolean().optional(),
        allowedWorkspacePaths: z.array(z.string()),
        allowedUnixSocketPaths: z.array(z.string()).optional(),
        allowedLoopbackPorts: z.array(z.number().int().min(1).max(65535)),
        resolved: z
          .strictObject({
            home: z.string(),
            allowedWorkspacePaths: z.array(z.string()),
            tmpPaths: z.array(z.string()),
            sensitivePathGroups: z.array(z.array(z.string())),
            personalPrivacyPathGroups: z.array(z.array(z.string())),
            systemFingerprintPathGroups: z.array(z.array(z.string())).optional(),
            allowedUnixSocketPaths: z.array(z.string())
          })
          .optional()
      })
    })
    .parse(JSON.parse(value))
  if (launch.endpoint) {
    const url = new URL(launch.endpoint)
    if (
      url.protocol !== 'http:' ||
      url.hostname !== '127.0.0.1' ||
      !url.port ||
      launch.policy.allowedLoopbackPorts.length !== 1 ||
      launch.policy.allowedLoopbackPorts[0] !== Number(url.port)
    ) {
      throw new Error('Invalid Shield listener')
    }
  } else if (launch.policy.killSwitchEnabled || launch.policy.driftGuardEnabled) {
    throw new Error('Missing Shield listener')
  }
  return launch
}

export function shieldPty(file: string, args: string[], env: NodeJS.ProcessEnv, daemon = false) {
  const serialized = daemon ? env[DAEMON_KEY] : undefined
  const launch: ShieldLaunch | undefined = serialized
    ? decodeLaunch(serialized)
    : shieldContext.getStore()
  return wrapSpawnWithShield(file, args, env, launch, true)
}
