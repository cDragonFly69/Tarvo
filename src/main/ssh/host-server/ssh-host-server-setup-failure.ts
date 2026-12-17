import type { SshManagedServerNodeDownloadBlocked } from '../../../shared/remote-runtime/ssh/ssh-types'
import { redactString } from '../../../shared/observability/redactor'
import { isSshCommandExitError } from '../remote-exec/remote-exec-command'
import {
  boundSetupFailureDetailViaRust,
  classifySetupFailureViaRust,
  type RustSetupFailureCauseNode
} from '../config/rust-remote-ssh-recovery-bridge'

export type SetupFailure = {
  detail: string
  /** The deferral code setup stopped on; thrown errors carry none. */
  code?: string
  /** Contact was lost mid-setup: nothing proves the host failed, so it is never called a failure. */
  contactLost?: true
  nodeDownloadBlocked?: SshManagedServerNodeDownloadBlocked
}

function collectErrorCauseChain(failure: unknown): {
  chain: RustSetupFailureCauseNode[]
  commandDetail?: string
} {
  const chain: RustSetupFailureCauseNode[] = []
  let commandDetail: string | undefined
  let current: unknown = failure
  for (let depth = 0; depth <= 4; depth += 1) {
    if (!(current instanceof Error)) {
      break
    }
    const mirror =
      'mirror' in current && typeof current.mirror === 'string' ? current.mirror : undefined
    if (isSshCommandExitError(current)) {
      commandDetail ??= `SSH command failed (exit ${current.exitCode}): ${current.diagnosticOutput ?? current.stdout}`
    }
    chain.push({
      name: current.name,
      message: commandDetail ?? current.message,
      mirror,
      isError: true
    })
    current = current.cause
  }
  return { chain, commandDetail }
}

export function setupFailure(failure: unknown): SetupFailure {
  const { chain, commandDetail } = collectErrorCauseChain(failure)
  const fallbackDetail =
    commandDetail ?? (failure instanceof Error ? failure.message : String(failure))
  const result = classifySetupFailureViaRust(chain, fallbackDetail)
  return { ...result, detail: commandDetail ?? result.detail }
}

export function boundedDetail(text: string): string {
  return boundSetupFailureDetailViaRust(redactString(text))
}
