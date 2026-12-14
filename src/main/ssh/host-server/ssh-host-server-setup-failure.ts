import type { SshManagedServerNodeDownloadBlocked } from '../../../shared/remote-runtime/ssh/ssh-types'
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

function collectErrorCauseChain(failure: unknown): RustSetupFailureCauseNode[] {
  const chain: RustSetupFailureCauseNode[] = []
  let current: unknown = failure
  for (let depth = 0; depth <= 4; depth += 1) {
    if (!(current instanceof Error)) {
      break
    }
    const mirror =
      'mirror' in current && typeof current.mirror === 'string' ? current.mirror : undefined
    chain.push({
      name: current.name,
      message: current.message,
      mirror,
      isError: true
    })
    current = current.cause
  }
  return chain
}

export function setupFailure(failure: unknown): SetupFailure {
  const chain = collectErrorCauseChain(failure)
  const fallbackDetail = failure instanceof Error ? failure.message : String(failure)
  return classifySetupFailureViaRust(chain, fallbackDetail)
}

export function boundedDetail(text: string): string {
  return boundSetupFailureDetailViaRust(text)
}
