import type {
  SshManagedServerServingNote,
  SshManagedServerStatus,
  SshManagedServerUpdateNote
} from '../../../shared/remote-runtime/ssh/ssh-types'
import type { TavrodManagedServing } from '../../managed-server/lifecycle/tavrod-managed-serving'
import { invokeRemoteSubcommandSync } from './rust-remote-ssh-bridge'

export type RustManagedRouteDecision = {
  route: 'managed'
  environmentId: string
  update?: SshManagedServerUpdateNote
  serving?: SshManagedServerServingNote
  fenceHeld?: true
}

export function evaluateUnservedManagedResultViaRust(
  environmentId: string,
  serving: TavrodManagedServing,
  executable?: string
): RustManagedRouteDecision | null {
  const res = invokeRemoteSubcommandSync<{ result: RustManagedRouteDecision | null }>(
    'remote-ssh-bridge',
    { op: 'managed_unserved_result', environmentId, serving },
    executable
  )
  return res.result
}

export function evaluateManagedResultAfterUpdateViaRust(
  environmentId: string,
  serving: TavrodManagedServing,
  update: { note?: SshManagedServerUpdateNote; reason?: string; fenceBusy?: boolean },
  executable?: string
): RustManagedRouteDecision {
  const res = invokeRemoteSubcommandSync<{ result: RustManagedRouteDecision }>(
    'remote-ssh-bridge',
    { op: 'managed_result_after_update', environmentId, serving, update },
    executable
  )
  return res.result
}

export type RustSetupFailureCauseNode = {
  name?: string
  message?: string
  mirror?: string
  isError: boolean
}

export type RustSetupFailureClassification = {
  detail: string
  contactLost?: true
  nodeDownloadBlocked?: { mirror: 'unset' | 'tried' | 'unsupported' }
}

export function classifySetupFailureViaRust(
  chain: readonly RustSetupFailureCauseNode[],
  fallbackDetail: string,
  executable?: string
): RustSetupFailureClassification {
  const res = invokeRemoteSubcommandSync<{ failure: RustSetupFailureClassification }>(
    'remote-ssh-bridge',
    { op: 'classify_setup_failure', chain: [...chain], fallbackDetail },
    executable
  )
  return res.failure
}

export function boundSetupFailureDetailViaRust(text: string, executable?: string): string {
  const res = invokeRemoteSubcommandSync<{ detail: string }>(
    'remote-ssh-bridge',
    { op: 'bound_setup_failure_detail', text },
    executable
  )
  return res.detail
}

export type RustHostServerStatusEvaluation = {
  isServed: boolean
  isKeptForBridgedTerminals: boolean
}

export function evaluateHostServerStatusViaRust(
  status: SshManagedServerStatus | undefined,
  executable?: string
): RustHostServerStatusEvaluation {
  const payloadStatus = status
    ? {
        kind: status.kind,
        bridged: 'bridged' in status ? status.bridged : undefined
      }
    : null
  const res = invokeRemoteSubcommandSync<{ evaluation: RustHostServerStatusEvaluation }>(
    'remote-ssh-bridge',
    { op: 'evaluate_host_server_status', status: payloadStatus },
    executable
  )
  return res.evaluation
}

export type RustRemoteRuntimeErrorClassification = {
  isRecoverable: boolean
  isQueueOverload: boolean
  suggestedAction: 'retry_backoff' | 'retry_after_drain' | 'fatal'
}

export function classifyRemoteRuntimeErrorViaRust(
  code: string | undefined,
  message: string,
  executable?: string
): RustRemoteRuntimeErrorClassification {
  const res = invokeRemoteSubcommandSync<{ classification: RustRemoteRuntimeErrorClassification }>(
    'remote-ssh-bridge',
    { op: 'classify_remote_runtime_error', code, message },
    executable
  )
  return res.classification
}
