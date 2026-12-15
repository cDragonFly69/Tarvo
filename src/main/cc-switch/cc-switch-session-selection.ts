import type {
  CcSwitchRouteBinding,
  CcSwitchSelection
} from '../../shared/cc-switch/cc-switch-types'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { sameCcSwitchRouteSource, sessionCcSwitchSelection } from './cc-switch-session-policy'
import { commitStructuredAgentSessionModelSelection } from '../native-chat/agent-session-wire/options/structured-agent-session-model-selection'

export async function changeCcSwitchSessionRoute(
  host: StructuredAgentSessionHost,
  sessionId: string,
  binding: CcSwitchRouteBinding | null,
  nativeModel?: string,
  modelPicked?: true,
  sourceName?: string,
  nativeEffort?: string
): Promise<CcSwitchSelection> {
  const { journal } = await host.conversation(sessionId)
  const changes = host.launchChanges()
  return changes.change(
    sessionId,
    async (assertCurrent, live) => {
      const { store } = host.deps
      const next = await commitStructuredAgentSessionModelSelection(
        store,
        { sessionId, journal },
        {
          kind: 'cc-switch-route',
          binding,
          nativeModel,
          nativeEffort,
          modelPicked,
          now: Date.now()
        },
        { check: assertCurrent, sourceName }
      )
      return sessionCcSwitchSelection(next, live ? !(await changes.canChange(sessionId)) : false)
    },
    { allowLive: (record) => sameCcSwitchRouteSource(record.ccSwitch, binding) }
  )
}
