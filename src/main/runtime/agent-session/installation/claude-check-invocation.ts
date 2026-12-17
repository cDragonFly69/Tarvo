import { createStructuredAgentEnvironmentResolvers } from '../environment/structured-agent-shell-environment'
import { claudeListingDeps } from '../model-catalog/structured-agent-model-catalog-discovery'
import { requireLegacyAgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { claudeConfigDirEnvPatch } from '../../../claude/structured/launch/claude-config-dir-pin'
import { resolveClaudeStructuredInvocation } from '../../../claude/structured/launch/claude-structured-launch-resolution'
import type { StructuredAgentModelCatalogDeps } from './structured-agent-runtime-registration-types'
export async function resolveClaudeCheckInvocation(
  deps: StructuredAgentModelCatalogDeps,
  signal: AbortSignal
) {
  if (!deps.resolveAgentAccountHome) {
    throw new Error('Claude account unavailable')
  }
  const home = requireLegacyAgentSessionAccountHome(await deps.resolveAgentAccountHome('claude'))
  const launch = claudeListingDeps({
    deps,
    environment: createStructuredAgentEnvironmentResolvers(deps)
  })
  return resolveClaudeStructuredInvocation({ ...launch, signal }, (base) => ({
    ...base,
    ...claudeConfigDirEnvPatch(home.path, { env: base })
  }))
}
