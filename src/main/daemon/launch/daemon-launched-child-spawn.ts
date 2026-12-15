import { spawnProcess } from '@tavro/process-host'
import type { ChildProcess } from 'node:child_process'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { removeChromiumDisabledSessionBus } from '../../pty/shell-startup/chromium-session-bus-env'
import {
  appImageDaemonIdentityPath,
  type AppImageDaemonLaunch
} from '../executable-host/linux/daemon-appimage-launch'
import { buildDurableDaemonScopeCommand } from '../process-scopes/daemon-cgroup-scope'
import type { AppImageGenerationDaemonLaunch } from '../executable-host/linux/daemon-appimage-generation-launch'
import { daemonLogArgs } from './daemon-launch-paths'
import { TERMINAL_SPAWN_ADMISSION_ARG } from '../admission/terminal-spawn-admission-mode'
import { FD_CLOSING_EXEC_ARGS } from './daemon-fd-closing-exec'
import {
  buildRustTerminalDaemonArgs,
  resolveRustTerminalDaemonExecutable
} from './rust-daemon-host'

export type DaemonChildSpawnOptions = {
  entryPath: string
  forkEntryPath: string
  relocatedExecPath?: string
  /** Linux AppImage: exec the AppImage file so the daemon owns its mount. */
  appImage?: AppImageDaemonLaunch
  /** Linux AppImage: run the bundled Node inside the extracted copy, off every mount. */
  extractedGeneration?: AppImageGenerationDaemonLaunch
  userDataPath: string
  socketPath: string
  tokenPath: string
  pidPath: string
  launchNonce: string
  macosLoginSessionWatch: boolean
  spawnAdmission?: 'observe' | 'enforce'
  /** Defaults to 10 s; a cold first exec on Windows can need longer. */
  startupTimeoutMs?: number
  /** Linux: the helper that execs the outermost command with only stdio and the IPC fd. */
  fdClosingExec?: string
}

export function buildDaemonScriptArgs(
  options: Omit<DaemonChildSpawnOptions, 'forkEntryPath' | 'relocatedExecPath'>,
  spawnerExecPath = process.execPath
): string[] {
  const {
    socketPath,
    tokenPath,
    pidPath,
    launchNonce,
    entryPath,
    appImage,
    extractedGeneration,
    macosLoginSessionWatch
  } = options
  return [
    '--socket',
    socketPath,
    '--token',
    tokenPath,
    '--pid-record',
    pidPath,
    '--launch-nonce',
    launchNonce,
    '--entry-path',
    extractedGeneration?.identityPath ??
      (appImage ? appImageDaemonIdentityPath(appImage) : entryPath),
    '--app-version',
    getAppEnvironment().getVersion(),
    '--spawner-exec-path',
    spawnerExecPath,
    ...(macosLoginSessionWatch ? ['--login-session-watch'] : []),
    ...(options.spawnAdmission === 'enforce' ? [TERMINAL_SPAWN_ADMISSION_ARG, 'enforce'] : []),
    ...daemonLogArgs()
  ]
}

/** Launch the pure Rust daemon binary; the self-reported identity matches hello, not any scope wrapper PID. */
export function spawnDaemonChildProcess(
  options: DaemonChildSpawnOptions,
  useDurableScope: boolean
): ChildProcess {
  const { userDataPath, launchNonce, fdClosingExec } = options
  const rustExecutable = resolveRustTerminalDaemonExecutable()
  const scriptArgs = buildDaemonScriptArgs(options)
  const scopeArgs = useDurableScope ? ['--fresh-daemon-scope'] : []
  const rustArgs = buildRustTerminalDaemonArgs(scriptArgs, scopeArgs)
  const daemonEnv: NodeJS.ProcessEnv = {
    ...process.env,
    TAVRO_USER_DATA_PATH: userDataPath
  }
  // Rust has no Node IPC channel or Electron runtime mode; never leak either to the daemon.
  delete daemonEnv.ELECTRON_RUN_AS_NODE
  delete daemonEnv.NODE_CHANNEL_FD
  delete daemonEnv.NODE_CHANNEL_SERIALIZATION_MODE
  delete daemonEnv.NODE_UNIQUE_ID
  removeChromiumDisabledSessionBus(daemonEnv)
  const direct = { command: rustExecutable, args: rustArgs, env: daemonEnv }
  const scoped = useDurableScope
    ? buildDurableDaemonScopeCommand(direct.command, direct.args, launchNonce, direct.env)
    : direct
  // Outermost, so neither systemd-run nor another wrapper holds main's fds.
  const program = fdClosingExec ?? scoped.command
  const args = fdClosingExec
    ? [...FD_CLOSING_EXEC_ARGS, scoped.command, ...scoped.args]
    : scoped.args
  return spawnProcess({
    program,
    args,
    cwd: userDataPath,
    env: scoped.env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe']
  })
}
