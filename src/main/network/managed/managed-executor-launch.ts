import { processEnvWithoutAgentSession } from '../../../shared/agent-launch/startup/parent-agent-session-env'
import {
  resolveProviderChildEnv,
  type ProviderProcessLaunch
} from '../../provider-process/provider-process-launch'
import { captureChannelForAgent } from './capture-channels'
import {
  applyCaptureProxyToLaunch,
  captureProxyEnvironmentForChannel
} from './capture-proxy-environment'
import { protectedProxyEndpoint } from './network-desktop'
import { isNetworkProxyEnvKey, managedProxyEnvironment } from './proxy-environment'

export function managedExecutorEnvironment<T extends NodeJS.ProcessEnv>(parent: T): T {
  const endpoint = protectedProxyEndpoint('executor')
  if (endpoint) {
    return managedProxyEnvironment(parent, endpoint)
  }
  return captureProxyEnvironmentForChannel(parent, 'executor') ?? parent
}

export function managedExecutorLaunch<T extends ProviderProcessLaunch>(
  launch: T,
  endpoint = protectedProxyEndpoint('executor')
): T {
  if (!endpoint) {
    return applyCaptureProxyToLaunch(
      launch,
      captureChannelForAgent(undefined, launch.command, launch.args),
      processEnvWithoutAgentSession()
    )
  }
  const inherited = processEnvWithoutAgentSession()
  const env = managedProxyEnvironment(resolveProviderChildEnv(launch, inherited), endpoint)
  return {
    ...launch,
    env: Object.fromEntries(
      Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)
    ),
    envToDelete: [
      ...(launch.envToDelete ?? []).filter((key) => !isNetworkProxyEnvKey(key)),
      ...Object.keys(inherited).filter(
        (key) => isNetworkProxyEnvKey(key) && !Object.hasOwn(env, key)
      )
    ]
  }
}
