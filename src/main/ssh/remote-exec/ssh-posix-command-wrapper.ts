import { wrapRemoteCommandForPosixShellViaRust } from '../config/rust-remote-ssh-protocol-bridge'

/** The compressed wrapper's exit when the host has no base64 or gzip; nothing ran. */
export const REMOTE_COMMAND_DECODER_UNAVAILABLE_EXIT = 125
export const REMOTE_COMMAND_DECODER_UNAVAILABLE = 'TAVRO_COMMAND_DECODER_UNAVAILABLE'

export function wrapRemoteCommandForPosixShell(
  command: string,
  options: { compress?: boolean } = {}
): string {
  return wrapRemoteCommandForPosixShellViaRust(command, options.compress !== false)
}
