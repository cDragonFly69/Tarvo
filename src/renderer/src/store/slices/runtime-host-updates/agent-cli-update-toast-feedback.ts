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
    toast.error(`${product} 更新失败`)
    return
  }
  const title = result.installedVersion
    ? `${product} 已更新至 v${result.installedVersion}`
    : `${product} 更新成功`
  const description =
    result.registryBehindLatest && result.latestVersion
      ? `当前安装源尚未同步 v${result.latestVersion}${result.restartRequired ? '，重启后生效' : ''}`
      : result.restartRequired
        ? '需要重启应用以使新版本生效'
        : undefined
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
            label: '立即重启',
            onClick: () => {
              void window.api.app.relaunch()
            }
          }
        }
      : {})
  })
}
