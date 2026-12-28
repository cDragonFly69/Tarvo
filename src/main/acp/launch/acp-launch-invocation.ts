import {
  antigravityChatAuthEnvironment,
  launchAntigravityChatAuth
} from '../../antigravity/antigravity-chat-auth-environment'
import { buildCcSwitchAntigravityLaunch } from '../../cc-switch/cc-switch-antigravity-launch'
import type { AgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { overlayEnvironmentVariables } from '../../../shared/shell/launch/environment-overlay'
import { assertStructuredAgentResolutionCurrent } from '../../native-chat/agent-launch/structured-agent-command-resolution'
import type { AntigravityChatAuthConfig } from '../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import type { AcpLaunchSpec } from './acp-launch-contract'
import { acpLaunchSpecForAccount, resolveAcpLaunchCommand } from './acp-launch-command'
import { withAgentSystemProxyEnvironment } from '../../network/agent-system-proxy-environment'
import { managedExecutorEnvironment } from '../../network/managed/managed-executor-launch'
import { dshCcSwitchLaunchEnv } from '../../dsh/dsh-cc-switch-launch-env'
import { withLoopbackNoProxy } from '../../cc-switch/cc-switch-cliproxy-gateway'
import type { AcpLaunchInvocation, AcpLaunchInvocationDeps } from './acp-structured-launch-types'

export async function readAcpLaunchInvocation(
  agentSpec: AcpLaunchSpec,
  accountHome: AgentSessionAccountHome,
  deps: AcpLaunchInvocationDeps
): Promise<AcpLaunchInvocation> {
  const spec = acpLaunchSpecForAccount(agentSpec, accountHome)
  assertStructuredAgentResolutionCurrent(deps.operation)
  const base = await deps.resolveEnvironment()
  assertStructuredAgentResolutionCurrent(deps.operation)
  const env: Record<string, string> = spec.account.environment(
    accountHome,
    overlayEnvironmentVariables(base, deps.resolveLaunchEnv?.(spec.agent), process.platform)
  )
  const commandSettings = deps.resolveCommandSettings?.()
  const ccSwitchAntigravity = spec.agent === 'antigravity' ? deps.ccSwitchRoute : undefined
  // Tavro's account-type setting reaches only agy run on a home Tavro owns.
  const antigravityChatAuth: AntigravityChatAuthConfig | undefined = ccSwitchAntigravity
    ? { method: 'gemini-api-key' }
    : launchAntigravityChatAuth(spec, commandSettings?.antigravityChatAuth)
  const envToDelete =
    spec.scrubEnvironment?.(env, deps.inheritedEnv ?? process.env, antigravityChatAuth) ?? []
  if (ccSwitchAntigravity) {
    const ccSwitchLaunch = await (
      deps.buildCcSwitchAntigravityLaunch ?? buildCcSwitchAntigravityLaunch
    )(ccSwitchAntigravity)
    assertStructuredAgentResolutionCurrent(deps.operation)
    Object.assign(env, ccSwitchLaunch.env)
  } else if (antigravityChatAuth) {
    Object.assign(env, await antigravityChatAuthEnvironment(antigravityChatAuth, env))
  }
  const dshLaunch =
    spec.agent === 'dsh' && deps.ccSwitchRoute?.route.app === 'dsh'
      ? await dshCcSwitchLaunchEnv(deps.ccSwitchRoute)
      : undefined
  if (dshLaunch) {
    Object.assign(env, dshLaunch.env)
  }
  Object.assign(env, spec.env)
  Object.assign(env, await withAgentSystemProxyEnvironment(spec.agent, env, deps))
  const managedEnv = managedExecutorEnvironment(env)
  for (const key of Object.keys(env)) {
    if (!(key in managedEnv)) {
      delete env[key]
    }
  }
  Object.assign(env, managedEnv)
  if (dshLaunch?.usesLoopbackBridge) {
    Object.assign(env, withLoopbackNoProxy(env))
  }
  assertStructuredAgentResolutionCurrent(deps.operation)
  const invocation = await resolveAcpLaunchCommand(spec, env, { ...deps, commandSettings })
  assertStructuredAgentResolutionCurrent(deps.operation)
  return {
    ...invocation,
    env: { ...env, ...invocation.env },
    envToDelete,
    spec,
    ...(antigravityChatAuth ? { antigravityChatAuth } : {}),
    ...(dshLaunch?.apiKeyEnv ? { dshApiKeyEnv: dshLaunch.apiKeyEnv } : {}),
    ...(dshLaunch?.extraShieldEnvKeys ? { dshShieldEnvKeys: dshLaunch.extraShieldEnvKeys } : {}),
    ...(dshLaunch?.providerPatch ? { dshProviderPatch: dshLaunch.providerPatch } : {})
  }
}
