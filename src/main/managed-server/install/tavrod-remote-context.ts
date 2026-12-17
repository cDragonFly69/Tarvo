import type { NodeRuntimeTarget } from '../../../shared/node-runtime/node-runtime-pin'
import { startSpan } from '../../observability/tracer'
import { tavrodFallbackHome } from '../host-state/tavrod-linux-home'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { TavrodActivationRecord } from '../activation/tavrod-activation-record'
import { readTavrodActivationRecord } from '../activation/tavrod-activation-record-store'
import { resolveTavrodRuntimeTarget } from '../lifecycle/tavrod-runtime-target'
import { LINUX_LIBC_FIRST_PROBE } from '../../node-runtime/linux-libc-probe'
import { execCommand } from '../../ssh/remote-exec/remote-exec-command'
import { prepareWindowsTavrodHost } from '../host-state/tavrod-windows-host-preparation'
import {
  isWslTavrodHostTarget,
  type TavrodHostTarget,
  type TavrodHostTransport
} from './tavrod-host-transport'
import {
  decideTavrodMachineHome,
  tavrodMachineDataRoot,
  tavrodMachineHomeDir,
  tavrodMachineHomeProbeCommand,
  tavrodMachineOwnershipUnresolvedMessage,
  parseTavrodMachineHomeProbe
} from '../host-state/tavrod-machine-home'
import {
  tavrodMachineClaimCommand,
  readTavrodMachineClaimAnswer
} from '../host-state/tavrod-machine-claim-command'
import { execTavrodRemote, type TavrodRemoteExecTarget } from './tavrod-remote-runtime-control'
import { readRemoteHomeCommand } from '../../ssh/remote-exec/ssh-remote-commands'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  normalizeRemoteHome,
  validateRemoteHome,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import { detectRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform-detection'
import { TavrodHostUnsupportedError } from '../../tavrod/diagnostics/tavrod-host-unavailable'
import { rememberSshHostPlatform } from '../../ssh/remote-host/ssh-host-platform-memo'

/** Default SSH generic retains compatibility with lifecycle consumers requiring SSH-only fields. */
export type TavrodRemoteContext<Target extends TavrodHostTarget = SshTarget> = {
  activationRecord: TavrodActivationRecord
  /** Select a compatible runtime when host glibc is below the default pin's floor. */
  serverTarget: NodeRuntimeTarget
  connection: TavrodHostTransport
  host: RemoteHostPlatform
  /** Login or machine-specific home for shared-home isolation; userDataDir must follow the same owner. */
  remoteHome: string
  target: Target
  userDataDir: string
}

export async function resolveTavrodRemoteContext<Target extends TavrodHostTarget = SshTarget>(
  target: Target,
  connection: TavrodHostTransport,
  signal?: AbortSignal,
  detectedHost?: RemoteHostPlatform,
  /**
   * Facts the caller already read on this host. `loginHome` serves only login-home placement;
   * `firstLibcProbeOutput` answers the libc probe's first command, whose fallbacks still run.
   */
  known: {
    loginHome?: string
    firstLibcProbeOutput?: string
    /** Replaces the plain activation record read; WSL reads its connect snapshot here. */
    readActivationRecord?: (
      target: TavrodRemoteExecTarget & { remoteHome: string; userDataDir: string }
    ) => Promise<TavrodActivationRecord>
  } = {}
): Promise<TavrodRemoteContext<Target>> {
  const host = detectedHost ?? (await detectRemoteHostPlatform(connection, { signal }))
  if (!host) {
    throw new TavrodHostUnsupportedError(
      isWslTavrodHostTarget(target)
        ? 'Tavro’s server doesn’t support this WSL distro’s platform. Use an x64 or arm64 Linux distro.'
        : 'Tavro’s server doesn’t support this SSH host’s platform.'
    )
  }
  const remote = { conn: connection, host, signal }
  const { tavrodHome: remoteHome, userDataDir } = await resolveTavrodMachineHome(
    remote,
    !isWslTavrodHostTarget(target),
    known.loginHome
  )
  let firstLibcProbeOutput = known.firstLibcProbeOutput
  const serverTarget = await resolveTavrodRuntimeTarget({
    conn: connection,
    host,
    signal,
    ...(firstLibcProbeOutput === undefined
      ? {}
      : {
          exec: async (command: string) => {
            if (command === LINUX_LIBC_FIRST_PROBE && firstLibcProbeOutput !== undefined) {
              const output = firstLibcProbeOutput
              firstLibcProbeOutput = undefined
              return output
            }
            // The fallbacks run exactly as the default exec would.
            return execCommand(connection, command, { signal })
          }
        })
  })
  if (!isWslTavrodHostTarget(target)) {
    rememberSshHostPlatform(target.id, host, serverTarget)
  }
  if (isWindowsRemoteHost(host)) {
    // Prepare pinned Node before even reading activation state on Windows.
    await prepareWindowsTavrodHost({
      conn: connection,
      host,
      remoteHome,
      serverTarget,
      signal
    })
  }
  const activationRecord = await (known.readActivationRecord ?? readTavrodActivationRecord)({
    ...remote,
    remoteHome,
    userDataDir
  })
  return {
    activationRecord,
    serverTarget,
    connection,
    host,
    remoteHome,
    target,
    userDataDir
  }
}

/** Resolve per-machine state for shared POSIX homes; Windows and WSL retain login-home placement. */
export async function resolveTavrodMachineHome(
  remote: TavrodRemoteExecTarget,
  keyByMachine: boolean,
  knownLoginHome?: string
): Promise<{ loginHome: string; tavrodHome: string; userDataDir: string }> {
  const { host } = remote
  if (!keyByMachine || isWindowsRemoteHost(host)) {
    const loginHome = normalizeRemoteHome(
      knownLoginHome ?? (await execTavrodRemote(remote, readRemoteHomeCommand(host))),
      host
    )
    if (!validateRemoteHome(loginHome, host)) {
      throw new Error(`Remote home is not a valid path: ${loginHome.slice(0, 100)}`)
    }
    return {
      loginHome,
      tavrodHome: loginHome,
      userDataDir: joinRemotePath(host, loginHome, '.tavro')
    }
  }
  const probe = parseTavrodMachineHomeProbe(
    await execTavrodRemote(remote, tavrodMachineHomeProbeCommand(host)),
    host
  )
  const { loginHome } = probe
  if (host.os === 'linux' && tavrodFallbackHome(loginHome)) {
    startSpan('ssh.managed-server.home-fallback').end()
  }
  let decision = decideTavrodMachineHome(probe, host)
  if (decision.kind === 'unresolved') {
    throw new Error(
      tavrodMachineOwnershipUnresolvedMessage(
        decision.machineKey,
        probe.identity?.hostname ?? null,
        decision.cause
      )
    )
  }
  if (decision.kind === 'claim') {
    const won = readTavrodMachineClaimAnswer(
      await execTavrodRemote(
        remote,
        tavrodMachineClaimCommand(host, loginHome, decision.machineKey)
      )
    )
    if (won.state !== 'present') {
      throw new Error(won.message)
    }
    decision =
      won.machineKey === decision.machineKey
        ? { kind: 'login-home' }
        : { kind: 'machine-home', machineKey: decision.machineKey }
  }
  if (decision.kind === 'login-home') {
    return {
      loginHome,
      tavrodHome: loginHome,
      userDataDir: joinRemotePath(host, loginHome, '.tavro')
    }
  }
  const tavrodHome = tavrodMachineHomeDir(host, loginHome, decision.machineKey)
  await execTavrodRemote(remote, `umask 077; mkdir -p ${quotePosixShell(tavrodHome)}`)
  return {
    loginHome,
    tavrodHome,
    userDataDir: tavrodMachineDataRoot(host, loginHome, decision.machineKey)
  }
}
