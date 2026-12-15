/** Keep interactive OpenSSH login unmanaged: omit -T, BatchMode and Tavro ControlMaster so the saved alias uses user ssh_config and terminal prompts/TTY. */
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { buildPlainSshTerminalArgsViaRust } from '../config/rust-remote-ssh-terminal-bridge'
import type { SystemSshBuildArgsOptions } from '../system-transport/system-ssh-args'

export function buildPlainSshTerminalArgs(
  target: SshTarget,
  options?: Pick<SystemSshBuildArgsOptions, 'aliasClaimedByConfig'>
): string[] {
  return buildPlainSshTerminalArgsViaRust(target, options?.aliasClaimedByConfig)
}
