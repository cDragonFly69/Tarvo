/** What the user can do when managed-server setup stops on a deferral code. */
export type SshHostServerSetupRemedy =
  | 'retry'
  | 'free-host-space'
  | 'stop-unmanaged-runtime'
  | 'see-details'

// A later connect clears these by itself: another run held the host, or the host didn't answer a probe.
const RETRYABLE_SETUP_CODES: ReadonlySet<string> = new Set([
  'tavrod_activation_fence_busy',
  'tavrod_candidate_preflight_unanswered',
  'tavrod_update_terminal_census_unavailable'
])

export function sshHostServerSetupRemedy(
  code: string | undefined,
  detail: string | undefined
): SshHostServerSetupRemedy {
  if (code === undefined) {
    return detail?.trim() ? 'see-details' : 'retry'
  }
  if (RETRYABLE_SETUP_CODES.has(code)) {
    return 'retry'
  }
  switch (code) {
    case 'tavrod_snapshot_space_insufficient':
      return 'free-host-space'
    case 'tavrod_initial_runtime_live':
      return 'stop-unmanaged-runtime'
    default:
      return 'see-details'
  }
}
