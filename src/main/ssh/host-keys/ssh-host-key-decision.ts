/** Keep host-key policy independent of handshake wiring and inject trust evidence for deterministic decisions. */
import { isEphemeralRuntimeSshOwner } from '../../../shared/remote-runtime/ssh/managed-tavrod-ssh-owner'
import type { SshTargetOwner } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { KnownHostsOutcome } from './ssh-known-hosts'
import { decideHostKeyViaRust } from '../config/rust-remote-ssh-protocol-bridge'

/** Prompt is reserved for future UI; current decisions never produce it. */
type HostKeyAction = 'accept' | 'accept-and-remember' | 'reject' | 'prompt'

export type HostKeyDecision = {
  action: HostKeyAction
  outcome: KnownHostsOutcome
  /** Name the disagreeing source so guidance points to a remedy that can work. */
  disagreeingSource?: 'tavro-store' | 'known-hosts'
  reason?: string
}

export type HostKeyPolicy =
  | { kind: 'standard' }
  /** Ephemeral VMs rotate keys each launch; accept first contact without accumulating stale trust. */
  | { kind: 'ephemeral' }

export function hostKeyPolicyForOwner(owner: SshTargetOwner | undefined): HostKeyPolicy {
  return isEphemeralRuntimeSshOwner(owner) ? { kind: 'ephemeral' } : { kind: 'standard' }
}

export type HostKeyDecisionInput = {
  knownHostsOutcome: KnownHostsOutcome
  storeOutcome: 'match' | 'mismatch' | 'unknown-type-known-host' | 'unknown'
  /** Effective `StrictHostKeyChecking`; anything unrecognised is treated as `ask`. */
  strictHostKeyChecking: string
  policy: HostKeyPolicy
  /** Suppressed site config may hide strict policy: refuse new durable-host trust while retaining already-known matches. */
  siteConfigSuppressed: boolean
  /** Existing unreadable known_hosts may hide a mismatch. Follow ssh by connecting, but never persist trust from incomplete evidence. */
  knownHostsUnreadable: boolean
  displayHost: string
  port: number
  /** Name the store file for changed store-only trust; ssh-keygen cannot remove entries absent from known_hosts. */
  hostKeyStoreFile?: string
}

/** Typed denial must stop credential prompts before any secret is offered to a possibly impersonated host. */
export class HostKeyVerificationError extends Error {
  readonly outcome: KnownHostsOutcome

  constructor(message: string, outcome: KnownHostsOutcome) {
    super(message)
    this.name = 'HostKeyVerificationError'
    this.outcome = outcome
  }
}

export function isHostKeyVerificationError(err: unknown): err is HostKeyVerificationError {
  return err instanceof HostKeyVerificationError
}

export function decideHostKey(input: HostKeyDecisionInput): HostKeyDecision {
  return decideHostKeyViaRust(input)
}
