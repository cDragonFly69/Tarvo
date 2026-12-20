import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import { agentCliProductName } from '@/components/agent-cli-update/agent-cli-product-name'
import type {
  AgentCliUpdateAgent,
  AgentCliUpdateRunResult
} from '../../../../../shared/agent-launch/installation/agent-cli-update'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const RESTART_TOAST_DURATION_MS = 12_000

/** Shows a toast summarizing an agent CLI update run, with a direct restart action when required. */
export function notifyAgentCliUpdateResult(
  target: RuntimeClientTarget,
  agent: AgentCliUpdateAgent,
  result: AgentCliUpdateRunResult
): void {
  const product = agentCliProductName(agent)
  if (!result.ok) {
    toast.error(
      translate('agentCliUpdate.failedProduct', 'Could not update {{product}}', { product })
    )
    return
  }
  const title = result.installedVersion
    ? translate('agentCliUpdate.installedProduct', 'Updated {{product}} to v{{version}}', {
        product,
        version: result.installedVersion
      })
    : translate('agentCliUpdate.updatedProduct', 'Updated {{product}}', { product })
  const description = [
    result.registryBehindLatest && result.latestVersion
      ? translate('agentCliUpdate.behind', 'The registry does not yet have v{{version}}.', {
          version: result.latestVersion
        })
      : null,
    result.restartRequired
      ? translate('agentCliUpdate.restartRequiredTitle', 'Restart to apply CLI updates')
      : null
  ]
    .filter(Boolean)
    .join(' ')
  const canRelaunch =
    result.restartRequired === true &&
    target.kind === 'local' &&
    typeof window !== 'undefined' &&
    typeof window.api?.app?.relaunch === 'function'
  toast.success(title, {
    ...(description ? { description } : {}),
    ...(canRelaunch
      ? {
          duration: RESTART_TOAST_DURATION_MS,
          action: {
            label: translate('agentCliUpdate.restartNow', 'Restart now'),
            onClick: () => {
              void window.api.app.relaunch()
            }
          }
        }
      : {})
  })
}
