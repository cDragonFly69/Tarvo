import type { PtySpawnResult } from '../../providers/pty/spawn-result'
import type { PtySpawnOperationState } from '../../ipc/pty/spawn/spawn-operation-state'
import { prepareShieldLaunch } from './shield-session-launch'
import { recordNetworkMonitorTraffic } from '../../ipc/network-monitor'
import { providerTrafficDomain } from '../network-monitor/provider-domain'

export async function spawnProviderWithShield(
  ctx: PtySpawnOperationState,
  agent: string | undefined
): Promise<PtySpawnResult> {
  if (!agent) {
    return ctx.provider.spawn(ctx.spawnOptions)
  }
  const shield = await prepareShieldLaunch({
    agent,
    remote: Boolean(ctx.args.connectionId),
    accountKey:
      ctx.spawnOptions.env?.CLAUDE_CONFIG_DIR ??
      ctx.spawnOptions.env?.CODEX_HOME ??
      ctx.spawnOptions.env?.ANTIGRAVITY_HOME ??
      ctx.spawnOptions.env?.DSH_HOME,
    workspacePaths: ctx.cwd ? [ctx.cwd] : []
  })
  const routeType = shield.enabled ? 'proxied' : 'direct'
  const recordLaunch = (): void => {
    recordNetworkMonitorTraffic({
      agent,
      domain: providerTrafficDomain(agent),
      routeType,
      bytes: 1024
    })
  }
  if (!shield.enabled) {
    const spawned = await ctx.provider.spawn(ctx.spawnOptions)
    recordLaunch()
    return spawned
  }
  const spawnOptions =
    Object.keys(shield.envOverlay).length > 0
      ? { ...ctx.spawnOptions, env: { ...ctx.spawnOptions.env, ...shield.envOverlay } }
      : ctx.spawnOptions
  try {
    const spawned = await shield.run(() => ctx.provider.spawn(spawnOptions))
    const unsubscribe = ctx.provider.onExit?.((payload) => {
      if (payload.id === spawned.id) {
        unsubscribe?.()
        void shield.dispose()
      }
    })
    return spawned
  } catch (error) {
    await shield.dispose()
    throw error
  }
}
