import type { z } from 'zod'
import type { CcSwitchRouteBinding } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { AgentSessionAccountHome } from '../../../../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { WorkerStartParams } from '../../../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'

export type WorkerStartInput = z.infer<typeof WorkerStartParams> & {
  resolvedRoute?: { binding: CcSwitchRouteBinding } | { home: AgentSessionAccountHome }
  /** Set internally when `model`/`effort` were defaulted from `--retry-of`, never supplied by callers. */
  inheritedLaunchPreferences?: boolean
}
