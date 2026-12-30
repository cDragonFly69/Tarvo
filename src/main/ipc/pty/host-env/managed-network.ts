import {
  CAPTURE_PROXY_NO_PROXY,
  MANAGED_CLAUDE_PROXY_ENV
} from '../../../../shared/network/network-proxy'
import { resolveStartupShell } from '../../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { captureProxyEndpointForAgent } from '../../../network/managed/capture-proxy-environment'
import { managedClaudeEnvironment } from '../../../network/managed/claude-network-environment'
import {
  getManagedNetworkIfConfigured,
  protectedProxyEndpoint
} from '../../../network/managed/network-desktop'
import {
  isNetworkProxyEnvKey,
  managedProxyEnvironment
} from '../../../network/managed/proxy-environment'
import { isClaudeLaunchCommand } from './fresh-spawn-routing'
import type { BuildPtyHostEnvOptions } from './types'

export async function applyPtyManagedNetworkEnv(
  baseEnv: Record<string, string>,
  opts: BuildPtyHostEnvOptions,
  launchCommandHint: string | undefined
): Promise<void> {
  const launchesClaude =
    opts.launchAgent === 'claude' || (!opts.launchAgent && isClaudeLaunchCommand(launchCommandHint))
  delete baseEnv[MANAGED_CLAUDE_PROXY_ENV]
  const protectedEndpoint =
    !launchesClaude && !opts.isWsl ? protectedProxyEndpoint('executor') : undefined
  const captureEndpoint =
    !protectedEndpoint && !opts.isWsl
      ? captureProxyEndpointForAgent(opts.launchAgent, launchCommandHint)
      : undefined
  const networkEnv = launchesClaude
    ? await managedClaudeEnvironment(baseEnv, {
        cwd: opts.cwd,
        remote: opts.isWsl,
        terminalCommand: launchCommandHint,
        terminalShell: resolveStartupShell(
          process.platform,
          /cmd(?:\.exe)?$/i.test(opts.shellPath ?? '') ? 'cmd' : undefined
        )
      })
    : protectedEndpoint
      ? managedProxyEnvironment(baseEnv, protectedEndpoint)
      : captureEndpoint
        ? managedProxyEnvironment(baseEnv, captureEndpoint, CAPTURE_PROXY_NO_PROXY)
        : baseEnv
  const requiredClaudeEndpoint =
    launchesClaude || opts.isWsl
      ? undefined
      : getManagedNetworkIfConfigured()?.claudeStrictProxy.requiredEndpoint
  if (requiredClaudeEndpoint) {
    baseEnv[MANAGED_CLAUDE_PROXY_ENV] = requiredClaudeEndpoint
  }
  if (networkEnv === baseEnv) {
    return
  }
  for (const key of Object.keys(baseEnv)) {
    if (isNetworkProxyEnvKey(key)) {
      delete baseEnv[key]
    }
  }
  Object.assign(baseEnv, networkEnv)
  if (launchesClaude && networkEnv.HTTPS_PROXY) {
    baseEnv[MANAGED_CLAUDE_PROXY_ENV] = networkEnv.HTTPS_PROXY
  }
}
