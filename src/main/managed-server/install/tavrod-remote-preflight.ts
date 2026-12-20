import { randomUUID } from 'node:crypto'
import { TAVROD_NODE_RUNTIME_IDENTITY } from '../../../shared/remote-runtime/tavrod-distribution/tavrod-node-runtime-identity'
import { TAVROD_NODE_RUNTIME_MARKER_FILENAME } from '../../../shared/remote-runtime/tavrod-distribution/tavrod-artifacts'
import {
  TAVROD_PROFILE_PREFLIGHT_FLAG,
  TAVROD_PROFILE_PREFLIGHT_TIMEOUT_MS,
  parseTavrodProfilePreflight,
  type TavrodProfilePreflightResponse
} from '../../../shared/remote-runtime/tavrod-distribution/tavrod-profile-preflight'
import { assertPosixTavrodHost } from './tavrod-remote-host-support'
import {
  tavrodWindowsNodeCommandLine,
  tavrodWindowsSlotOpCommand,
  readTavrodWindowsEncodedAnswer
} from './tavrod-remote-windows-node'
import { readWindowsTavrodSlotEntry } from './tavrod-remote-launch-windows'
import { TAVROD_WINDOWS_RUNTIME_MARKER } from '../host-state/tavrod-windows-host-script'
import { tavrodNodeSlotRuntimeCommand, selectTavrodSlotEntryCommand } from './tavrod-remote-runtime'
import { execCommand, isSshCommandExitError } from '../../ssh/remote-exec/remote-exec-command'
import { SYSTEM_SSH_TRANSPORT_EXIT_CODE } from '../../ssh/system-transport/system-ssh-operation-lifecycle'
import { errorMessage } from '../../../shared/errors/error-message'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import type { TavrodHostTransport } from './tavrod-host-transport'

/** The preflight timed out or lost its channel before the host answered, so it proves nothing about the host. */
export class TavrodPreflightUnansweredError extends Error {
  constructor(cause: unknown) {
    super(errorMessage(cause), { cause })
    this.name = 'TavrodPreflightUnansweredError'
  }
}

export function tavrodProfilePreflightCommand(
  host: RemoteHostPlatform,
  directory: string,
  nonce: string,
  remoteHome: string,
  probeDaemonsUnder?: string
): string {
  assertPosixTavrodHost(host)
  // New candidates always use pinned Node; host Node fallback could mask an incomplete slot.
  const marker = quotePosixShell(
    joinRemotePath(host, directory, TAVROD_NODE_RUNTIME_MARKER_FILENAME)
  )
  const launch = [
    // Match production launch: SSH can leave HOME pointing at a nonexistent NAS directory.
    `HOME=${quotePosixShell(remoteHome)}`,
    'TAVRO_BACKGROUND_LAUNCH=1',
    '"$tavrod_runtime"',
    '"$tavrod_entry"',
    TAVROD_PROFILE_PREFLIGHT_FLAG,
    quotePosixShell(nonce),
    ...(probeDaemonsUnder === undefined ? [] : [quotePosixShell(probeDaemonsUnder)])
  ].join(' ')
  return `[ -e ${marker} ] || exit 78; ${tavrodNodeSlotRuntimeCommand(host, directory)}${selectTavrodSlotEntryCommand(host, directory)}; ${launch}`
}

/** Qualify the candidate; given the served data root, it also names the daemon generations alive there. */
export async function preflightInstalledTavrod(options: {
  conn: TavrodHostTransport
  host: RemoteHostPlatform
  remoteInstallDir: string
  remoteHome: string
  probeDaemonsUnder?: string
  fullVersion: string
  signal?: AbortSignal
}): Promise<TavrodProfilePreflightResponse> {
  const nonce = randomUUID()
  const command = isWindowsRemoteHost(options.host)
    ? await windowsTavrodProfilePreflightCommand(options, nonce)
    : tavrodProfilePreflightCommand(
        options.host,
        options.remoteInstallDir,
        nonce,
        options.remoteHome,
        options.probeDaemonsUnder
      )
  const output = await execPreflightCommand(options.conn, command, {
    signal: options.signal,
    timeoutMs: TAVROD_PROFILE_PREFLIGHT_TIMEOUT_MS,
    wrapCommand: !isWindowsRemoteHost(options.host)
  })
  return parseTavrodProfilePreflight(
    output,
    nonce,
    TAVROD_NODE_RUNTIME_IDENTITY,
    options.fullVersion
  )
}

async function execPreflightCommand(
  conn: TavrodHostTransport,
  command: string,
  options: NonNullable<Parameters<typeof execCommand>[2]>
): Promise<string> {
  const systemSsh = conn.usesSystemSshTransport?.() === true
  try {
    return await execCommand(conn, command, options)
  } catch (error) {
    // Only the remote command's own exit is the host's answer; OpenSSH exits 255 for itself.
    const hostExited =
      isSshCommandExitError(error) &&
      !(systemSsh && error.exitCode === SYSTEM_SSH_TRANSPORT_EXIT_CODE)
    if (hostExited || options.signal?.aborted) {
      throw error
    }
    throw new TavrodPreflightUnansweredError(error)
  }
}

// Windows uses plain argv; tavrod opens no window and needs no background-launch environment.
async function windowsTavrodProfilePreflightCommand(
  options: {
    conn: TavrodHostTransport
    host: RemoteHostPlatform
    remoteInstallDir: string
    probeDaemonsUnder?: string
    signal?: AbortSignal
  },
  nonce: string
): Promise<string> {
  const { host, remoteInstallDir } = options
  const slotAnswer = await execPreflightCommand(
    options.conn,
    tavrodWindowsSlotOpCommand(host, remoteInstallDir, 'slot-runtime', [remoteInstallDir]),
    { signal: options.signal, wrapCommand: false }
  )
  const runtime = readTavrodWindowsEncodedAnswer(slotAnswer, TAVROD_WINDOWS_RUNTIME_MARKER)
  if (!runtime) {
    throw new Error('The Windows host did not name the runtime this tavrod slot needs.')
  }
  return tavrodWindowsNodeCommandLine(runtime, [
    readWindowsTavrodSlotEntry(slotAnswer, host, remoteInstallDir),
    TAVROD_PROFILE_PREFLIGHT_FLAG,
    nonce,
    ...(options.probeDaemonsUnder === undefined ? [] : [options.probeDaemonsUnder])
  ])
}
