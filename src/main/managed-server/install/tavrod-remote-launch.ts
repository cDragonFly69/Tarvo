// Redirect detached candidate stdout to its version directory so readiness does not hold SSH open.
import type { TavrodLaunchEnvEntry } from './tavrod-host-transport'
import {
  TAVROD_LAUNCHER_FILENAME,
  TAVROD_SERVER_ENTRY_FILENAME
} from '../../../shared/remote-runtime/tavrod-distribution/tavrod-artifacts'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  remoteBasename,
  remoteDirname,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import { RELAY_REMOTE_DIR } from './remote-install-root'
import { tavrodFallbackHome } from '../host-state/tavrod-linux-home'
import { TAVROD_WSL_HOST_ENV } from '../../../shared/remote-runtime/serve-supervisor/tavrod-server-launch-env'
import {
  assertPosixTavrodHost as assertPosixHost,
  TAVROD_LOG_FILENAME,
  TAVROD_PID_FILENAME,
  TAVROD_LAUNCH_MACHINE_COMMAND,
  TAVROD_PID_MACHINE_FILENAME,
  TAVROD_READINESS_FILENAME,
  TAVROD_READINESS_MAX_BYTES,
  posixProcessAliveShellFunction,
  posixProcessArgsShellFunction
} from './tavrod-remote-host-support'
import type { ServeReadiness } from '../../server/serve-readiness'
import { selectTavrodSlotRuntimeCommand } from './tavrod-remote-runtime'
import { TAVROD_STOP_REQUEST_FILENAME } from '../../../shared/remote-runtime/tavrod-lifecycle/tavrod-stop-request'
import { tavrodWindowsSlotOpCommand } from './tavrod-remote-windows-node'
import {
  captureTavrodLaunchSshSessionCommand,
  recordsTavrodLaunchSshSession,
  writeTavrodLaunchSshSessionCommand
} from './tavrod-launch-ssh-session'
import {
  TAVROD_E2E_IDLE_TIMEOUT_ENV,
  readTavrodE2EIdleTimeoutMs
} from '../../../shared/remote-runtime/tavrod-lifecycle/tavrod-idle-exit'
import { TAVROD_MANAGED_ACTIVATION_ROOT_ENV } from '../../../shared/remote-runtime/serve-supervisor/tavrod-managed-launch-env'

export type TavrodLaunchSpec = {
  remoteInstallDir: string
  nodePath: string
  fullVersion: string
  /** Shared across versions; rollback requires a snapshot. */
  userDataDir: string
  bindHost: string
  port: number
  /** Shared activation fence; managed SSH launches may idle out. */
  activationRoot: string
}

/** Older tavrod versions ignore these launch variables. */
export function tavrodManagedLaunchEnv(
  spec: TavrodLaunchSpec,
  env: NodeJS.ProcessEnv = process.env
): [string, string][] {
  const e2eTimeout = readTavrodE2EIdleTimeoutMs(env)
  return [
    [TAVROD_MANAGED_ACTIVATION_ROOT_ENV, spec.activationRoot],
    ...(e2eTimeout === null
      ? []
      : [[TAVROD_E2E_IDLE_TIMEOUT_ENV, String(e2eTimeout)] satisfies [string, string]])
  ]
}

/** WSL without systemd kills nohup children with wsl.exe --exec; use a separate session. */
export type TavrodLaunchDetach = 'nohup' | 'setsid'

const TAVROD_SETSID_PID_WAIT_TRIES = 100

/** Halving V8's 16 MB semi-spaces saves ~30 MB idle RSS; a CLI flag because the heap cannot be resized later. */
export const TAVROD_RUNTIME_V8_FLAGS = '--max-semi-space-size=8'

/** Pass bind explicitly so launch policy cannot change with installed-version defaults. */
export function tavrodLaunchCommand(
  host: RemoteHostPlatform,
  spec: TavrodLaunchSpec,
  detach: TavrodLaunchDetach = 'nohup',
  hostEnv: readonly TavrodLaunchEnvEntry[] = []
): string {
  assertPosixHost(host)
  const dir = quotePosixShell(spec.remoteInstallDir)
  // Relative artifact paths reduce command size; every use follows the same-shell cd.
  const readiness = quotePosixShell(TAVROD_READINESS_FILENAME)
  const log = quotePosixShell(TAVROD_LOG_FILENAME)
  // PID writes run outside nohup’s backgrounded cd; reuse one absolute path to stay within command budgets.
  const pidFile = '"$tavrod_pid"'
  // Liveness matches runtime argv against the absolute entry path.
  const entry = quotePosixShell(
    joinRemotePath(host, spec.remoteInstallDir, TAVROD_LAUNCHER_FILENAME)
  )
  const baseDir = remoteDirname(spec.remoteInstallDir.replace(/\/+$/u, ''), host)
  // Tighten only the managed root, never an unrelated custom-slot parent.
  const privateDirs = [
    ...(remoteBasename(baseDir, host) === RELAY_REMOTE_DIR ? [baseDir] : []),
    spec.remoteInstallDir
  ]
  // Capture in the launching shell; detached subshell variables do not return here.
  const recordSession = detach === 'nohup' && recordsTavrodLaunchSshSession(host)
  const home = host.os === 'linux' && detach === 'nohup' && tavrodFallbackHome(spec.userDataDir)
  const launchEnv = [
    ...(home ? [`HOME=${quotePosixShell(home)}`] : []),
    `TAVRO_VERSION=${quotePosixShell(spec.fullVersion)}`,
    `TAVRO_USER_DATA=${quotePosixShell(spec.userDataDir)}`,
    ...tavrodManagedLaunchEnv(spec).map(([name, value]) => `${name}=${quotePosixShell(value)}`)
  ]
  return [
    `tavrod_pid=${quotePosixShell(joinRemotePath(host, spec.remoteInstallDir, TAVROD_PID_FILENAME))};`,
    // Record the launching machine before detaching; absent boot identity leaves it unverified.
    `{ ${TAVROD_LAUNCH_MACHINE_COMMAND};}>"$tavrod_pid${TAVROD_PID_MACHINE_FILENAME.slice(TAVROD_PID_FILENAME.length)}" 2>/dev/null;`,
    ...(recordSession ? [captureTavrodLaunchSshSessionCommand()] : []),
    // Preserve login umask for daemon children creating user files.
    'tavrod_login_umask=$(umask);',
    // Pairing-token artifacts need umask 077 from creation; semicolon also covers the external PID write.
    'umask 077;',
    // Tighten existing artifacts best-effort; umask cannot repair their modes.
    `{ chmod 700 ${privateDirs.map(quotePosixShell).join(' ')} 2>/dev/null || :; } &&`,
    `cd ${dir} &&`,
    `${selectTavrodSlotRuntimeCommand(host, spec.remoteInstallDir, spec.nodePath)} &&`,
    // Truncate so relaunch cannot activate on the previous process’s readiness.
    `: > ${readiness} &&`,
    // Required: truncating redirects retain old file modes.
    `chmod 600 ${readiness} &&`,
    `{ chmod 600 ${pidFile} ${log} 2>/dev/null || :; } &&`,
    `rm -f ${quotePosixShell(TAVROD_STOP_REQUEST_FILENAME)} &&`,
    ...(detach === 'setsid' ? [`rm -f ${pidFile} &&`] : []),
    ...(detach === 'setsid'
      ? setsidLaunchTail(entry, spec, readiness, log, pidFile, launchEnv, hostEnv)
      : [
          // Open redirects under 077 before restoring daemon login umask.
          '{ umask "$tavrod_login_umask" &&',
          ...launchEnv,
          // exec keeps $! equal to runtime PID; in-place launcher loading also preserves older clients’ argv checks.
          `exec nohup "$tavrod_runtime" $tavrod_runtime_flags ${TAVROD_RUNTIME_V8_FLAGS} ${entry}`,
          `--json --bind ${quotePosixShell(spec.bindHost)} --port ${String(spec.port)};`,
          `} > ${readiness} 2>> ${log} < /dev/null &`,
          `echo $! > ${pidFile} &&`,
          ...(recordSession
            ? [`${writeTavrodLaunchSshSessionCommand(host, spec.userDataDir)} &&`]
            : []),
          `cat ${pidFile}`
        ])
  ].join(' ')
}

/** setsid -f exits its parent, so the exec child records $$; BusyBox uses background setsid without -f. */
function setsidLaunchTail(
  entry: string,
  spec: TavrodLaunchSpec,
  readiness: string,
  log: string,
  pidFile: string,
  launchEnv: readonly string[],
  hostEnv: readonly TavrodLaunchEnvEntry[]
): string[] {
  return [
    ...launchEnv,
    // Only WSL setsid launches receive this marker.
    `${TAVROD_WSL_HOST_ENV}=1`,
    ...hostEnv.map(launchEnvAssignment),
    'sh -c \'tavrod_detach() { if setsid -f true >/dev/null 2>&1; then setsid -f "$@"; ' +
      'else setsid "$@" & fi; }; tavrod_detach "$@"\' tavrod-detach',
    `sh -c 'echo $$ > "$1" && umask "$2" && shift 2 && exec "$@"' tavrod-launch ${pidFile}`,
    '"$tavrod_login_umask"',
    `"$tavrod_runtime" $tavrod_runtime_flags ${TAVROD_RUNTIME_V8_FLAGS} ${entry}`,
    `--json --bind ${quotePosixShell(spec.bindHost)} --port ${String(spec.port)}`,
    `> ${readiness} 2>> ${log} < /dev/null &&`,
    `tavrod_wait=0; while [ ! -s ${pidFile} ] && [ "$tavrod_wait" -lt ${TAVROD_SETSID_PID_WAIT_TRIES} ];`,
    'do sleep 0.05; tavrod_wait=$((tavrod_wait + 1)); done;',
    `cat ${pidFile}`
  ]
}

function launchEnvAssignment([name, value, mode]: TavrodLaunchEnvEntry): string {
  if (mode !== 'keep-existing') {
    return `${assertEnvName(name)}=${quotePosixShell(value)}`
  }
  // Inside "${NAME:-default}" quotes are literal, so only quote-free defaults are expressible.
  if (!/^[A-Za-z0-9._=:,/-]+$/.test(value)) {
    throw new Error(`tavrod_launch_env_default_invalid:${name}`)
  }
  return `${assertEnvName(name)}="\${${name}:-${value}}"`
}

function assertEnvName(name: string): string {
  if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) {
    throw new Error(`tavrod_launch_env_name_invalid:${name}`)
  }
  return name
}

export function readTavrodReadinessCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string
): string {
  assertPosixHost(host)
  const readiness = quotePosixShell(
    joinRemotePath(host, remoteInstallDir, TAVROD_READINESS_FILENAME)
  )
  return `head -c ${TAVROD_READINESS_MAX_BYTES + 1} ${readiness} 2>/dev/null || true`
}

/** LIVE/DEAD/UNKNOWN distinguish proven state from missing/denied identity probes.
 * No PID or readiness file means NEVER_LAUNCHED, which also proves this slot has no process. */
export function tavrodLivenessProbeCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string
): string {
  if (isWindowsRemoteHost(host)) {
    return tavrodWindowsSlotOpCommand(host, remoteInstallDir, 'liveness', [remoteInstallDir])
  }
  const pidFile = quotePosixShell(joinRemotePath(host, remoteInstallDir, TAVROD_PID_FILENAME))
  const readiness = quotePosixShell(
    joinRemotePath(host, remoteInstallDir, TAVROD_READINESS_FILENAME)
  )
  const launcher = quotePosixShell(joinRemotePath(host, remoteInstallDir, TAVROD_LAUNCHER_FILENAME))
  const server = quotePosixShell(
    joinRemotePath(host, remoteInstallDir, TAVROD_SERVER_ENTRY_FILENAME)
  )
  return [
    posixProcessAliveShellFunction({ refuseUnverifiable: true }),
    posixProcessArgsShellFunction(),
    // PID reuse needs argv identity; absent ps leaves conservative liveness checks to decide.
    `tavrod_launcher=${launcher}; tavrod_server=${server};`,
    // The probe's own shell, or the shell wrapping it, carries the slot paths in its argv; after a
    // restart either can hold the old PID. A shell elsewhere may be an older launcher's live parent.
    'tavrod_reused() { { [ "$1" = "$$" ] || [ "$1" = "$PPID" ]; } && return 0; ' +
      'args=$(tavrod_args "$1") && [ -n "$args" ] && ' +
      'case "$args" in *"$tavrod_launcher"* | *"$tavrod_server"*) return 1;; *) return 0;; esac; };',
    `pid=$(cat ${pidFile} 2>/dev/null);`,
    'case "$pid" in',
    `"" ) if [ -e ${pidFile} ] || [ -e ${readiness} ]; then echo UNKNOWN; else echo ${TAVROD_NEVER_LAUNCHED}; fi;;`,
    '*[!0-9]* ) echo UNKNOWN;;',
    '* ) if tavrod_reused "$pid"; then echo DEAD; elif tavrod_alive "$pid"; then echo LIVE; else echo DEAD; fi;;',
    'esac'
  ].join(' ')
}

export const TAVROD_NEVER_LAUNCHED = 'NEVER_LAUNCHED'

export type TavrodLiveness = 'LIVE' | 'DEAD' | 'UNKNOWN' | typeof TAVROD_NEVER_LAUNCHED

export function parseTavrodLiveness(output: string): TavrodLiveness {
  const value = output.trim().split('\n').pop()?.trim()
  return value === 'LIVE' || value === 'DEAD' || value === TAVROD_NEVER_LAUNCHED ? value : 'UNKNOWN'
}

/** Only DEAD/NEVER_LAUNCHED permit lifecycle changes; UNKNOWN proves nothing. */
export function tavrodLivenessProvenExited(liveness: TavrodLiveness): boolean {
  return liveness === 'DEAD' || liveness === TAVROD_NEVER_LAUNCHED
}

export function tavrodLivenessAnswerBlocksGc(output: string): boolean {
  return tavrodLivenessBlocksGc(parseTavrodLiveness(output))
}

export function tavrodLivenessBlocksGc(liveness: TavrodLiveness): boolean {
  return !tavrodLivenessProvenExited(liveness)
}

export type TavrodReadinessParse =
  | { state: 'ready'; readiness: ServeReadiness }
  | { state: 'pending' }
  | { state: 'malformed'; reason: string }

/** Treat an unfinished last line as pending; polling can race a candidate stdout append. */
export function parseTavrodReadinessOutput(raw: string): TavrodReadinessParse {
  if (Buffer.byteLength(raw, 'utf8') > TAVROD_READINESS_MAX_BYTES) {
    return { state: 'malformed', reason: 'readiness payload exceeds the 256 KiB limit' }
  }
  const lines = raw.split('\n')
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) {
      continue
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      // Only an unterminated last line can recover from a partial write.
      return index === lines.length - 1
        ? { state: 'pending' }
        : { state: 'malformed', reason: 'readiness line is not valid JSON' }
    }
    if (typeof parsed !== 'object' || parsed === null) {
      continue
    }
    const payload = parsed as { type?: unknown }
    if (payload.type !== 'tavro_server_ready') {
      return {
        state: 'malformed',
        reason: `expected an tavro_server_ready line, got type=${JSON.stringify(payload.type)}`
      }
    }
    return { state: 'ready', readiness: toServeReadiness(payload as Record<string, unknown>) }
  }
  return { state: 'pending' }
}

function toServeReadiness(payload: Record<string, unknown>): ServeReadiness {
  return {
    runtimeId: typeof payload.runtimeId === 'string' ? payload.runtimeId : '',
    boundEndpoint: typeof payload.boundEndpoint === 'string' ? payload.boundEndpoint : null,
    advertisedEndpoint:
      typeof payload.advertisedEndpoint === 'string' ? payload.advertisedEndpoint : null,
    managedWslCliReconciliation:
      payload.managedWslCliReconciliation === 'pending' ||
      payload.managedWslCliReconciliation === 'failed'
        ? payload.managedWslCliReconciliation
        : 'settled',
    pairing: payload.pairing as ServeReadiness['pairing'],
    ...(payload.health ? { health: payload.health as ServeReadiness['health'] } : {})
  }
}
