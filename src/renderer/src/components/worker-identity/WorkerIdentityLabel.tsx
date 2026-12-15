import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { NativeChatModelIcon } from '@/components/native-chat/session/options/controls/NativeChatModelIcon'
import { cn } from '@/lib/class-names'
import { workerIdentityField } from '../../../../shared/workers/worker-identity'
import {
  useWorkerIdentityView,
  workerIdentityClassName,
  type WorkerIdentitySource,
  type WorkerIdentityView
} from './use-worker-identity'

export type WorkerIdentityLabelProps = WorkerIdentitySource & {
  /** Show the agent / model brand icon before the compact identity text. */
  showIcon?: boolean
  /** Show only the provider · model · effort parts, without elapsed. */
  excludeElapsed?: boolean
  /** A view already resolved by the caller, sharing one clock and route lookup. */
  view?: WorkerIdentityView
  className?: string
  iconClassName?: string
}

/** The shared compact worker identity micro-label: agent icon + `Provider · Model · Effort · Elapsed`. */
export function WorkerIdentityLabel(props: WorkerIdentityLabelProps): React.JSX.Element | null {
  if (props.view) {
    return <WorkerIdentityLabelView {...props} view={props.view} />
  }
  return <WorkerIdentityLabelWithHook {...props} />
}

function WorkerIdentityLabelWithHook(props: WorkerIdentityLabelProps): React.JSX.Element | null {
  const view = useWorkerIdentityView(props)
  return <WorkerIdentityLabelView {...props} view={view} />
}

function WorkerIdentityLabelView({
  view,
  showIcon = true,
  excludeElapsed = false,
  className,
  iconClassName,
  agent: agentSource,
  model
}: WorkerIdentityLabelProps & { view: WorkerIdentityView }): React.JSX.Element | null {
  const text = excludeElapsed ? view.badge : view.subtitle
  if (!text) {
    return null
  }
  const agent = workerIdentityField(agentSource)
  return (
    <span
      data-worker-identity=""
      title={view.tooltip || undefined}
      className={cn('inline-flex min-w-0 items-center gap-1', workerIdentityClassName(className))}
    >
      {showIcon ? (
        <span
          data-worker-identity-icon=""
          className={cn('flex size-3 shrink-0 items-center justify-center', iconClassName)}
        >
          {agent ? (
            <AgentTypeIcon agentType={agent} size={12} />
          ) : model ? (
            <NativeChatModelIcon model={model} size={12} />
          ) : null}
        </span>
      ) : null}
      <span data-worker-identity-text="" className="min-w-0 truncate tabular-nums">
        {text}
      </span>
    </span>
  )
}
