import type { spawnProcess } from '@tavro/process-host'
import { RustNdjsonWorker } from './rust-ndjson-worker'
import type {
  ProcessHostRequest,
  ProcessHostResponse,
  RustLsofDirectoryOutcome,
  RustLsofSocketOutcome,
  RustPtyProcessRow,
  RustTerminalProcessRow,
  RustWindowsTreeKillOutcome
} from './rust-process-host-protocol'

export type {
  RustLsofDirectoryOutcome,
  RustLsofSocketOutcome,
  RustPtyProcessRow,
  RustTerminalProcessRow,
  RustWindowsTreeKillOutcome
} from './rust-process-host-protocol'

function requireField<T>(value: T | undefined, field: string, op: string): T {
  if (value === undefined) {
    throw new Error(`Rust process-host response missing ${field} for ${op}`)
  }
  return value
}

export class RustProcessHostClient {
  private readonly worker: RustNdjsonWorker<ProcessHostRequest, ProcessHostResponse>

  constructor(options?: { executable?: string; spawn?: typeof spawnProcess }) {
    this.worker = new RustNdjsonWorker({
      subcommand: 'runtime-process-host',
      executable: options?.executable,
      spawn: options?.spawn
    })
  }

  dispose(): void {
    this.worker.dispose()
  }

  async capturePtyProcessTable(
    rootPid: number,
    timeoutMs?: number,
    signal?: AbortSignal
  ): Promise<{ rawOutput: string; rows: RustPtyProcessRow[] }> {
    const resp = await this.worker.request(
      { op: 'capture_pty_process_table', root_pid: rootPid, timeout_ms: timeoutMs },
      signal
    )
    return {
      rawOutput: requireField(resp.rawOutput, 'rawOutput', 'capture_pty_process_table'),
      rows: requireField(resp.ptyRows, 'ptyRows', 'capture_pty_process_table')
    }
  }

  async readLinuxSessionId(pid: number): Promise<number | null> {
    const resp = await this.worker.request({ op: 'read_linux_session_id', pid })
    return resp.sessionId ?? null
  }

  async probePtyForegroundGroup(
    rootPid: number,
    ptsName: string,
    currentPid?: number,
    timeoutMs?: number
  ): Promise<number | null> {
    const resp = await this.worker.request({
      op: 'probe_pty_foreground_group',
      root_pid: rootPid,
      pts_name: ptsName,
      current_pid: currentPid,
      timeout_ms: timeoutMs
    })
    return resp.pgid ?? null
  }

  async readTerminalPs(args: readonly string[], timeoutMs?: number): Promise<string | null> {
    const resp = await this.worker.request({
      op: 'read_terminal_ps',
      args: [...args],
      timeout_ms: timeoutMs
    })
    return resp.rawOutput ?? null
  }

  async readTerminalProcessRows(
    rootPid: number,
    timeoutMs?: number
  ): Promise<{ tty: string; rows: RustTerminalProcessRow[] } | null> {
    const resp = await this.worker.request({
      op: 'read_terminal_process_rows',
      root_pid: rootPid,
      timeout_ms: timeoutMs
    })
    if (!resp.tty || !resp.terminalRows) {
      return null
    }
    return { tty: resp.tty, rows: resp.terminalRows }
  }

  async probeLsofDirectory(
    directory: string,
    timeoutMs?: number
  ): Promise<RustLsofDirectoryOutcome> {
    const resp = await this.worker.request({
      op: 'probe_lsof_directory',
      directory,
      timeout_ms: timeoutMs
    })
    return requireField(resp.lsofDirectory, 'lsofDirectory', 'probe_lsof_directory')
  }

  async probeLsofUnixSocket(
    socketPath: string,
    timeoutMs?: number
  ): Promise<RustLsofSocketOutcome> {
    const resp = await this.worker.request({
      op: 'probe_lsof_unix_socket',
      socket_path: socketPath,
      timeout_ms: timeoutMs
    })
    return requireField(resp.lsofSocket, 'lsofSocket', 'probe_lsof_unix_socket')
  }

  async terminateWindowsProcessTree(
    rootPid: number,
    timeoutMs?: number
  ): Promise<RustWindowsTreeKillOutcome> {
    const resp = await this.worker.request({
      op: 'terminate_windows_process_tree',
      root_pid: rootPid,
      timeout_ms: timeoutMs
    })
    return requireField(resp.windowsTreeKill, 'windowsTreeKill', 'terminate_windows_process_tree')
  }

  async probeSystemPtyLimit(timeoutMs?: number): Promise<number | null> {
    const resp = await this.worker.request({
      op: 'probe_system_pty_limit',
      timeout_ms: timeoutMs
    })
    return resp.ptyLimit ?? null
  }
}

let sharedClient: RustProcessHostClient | null = null

export function getRustProcessHostClient(): RustProcessHostClient {
  sharedClient ??= new RustProcessHostClient()
  return sharedClient
}

export function disposeRustProcessHostClient(): void {
  sharedClient?.dispose()
  sharedClient = null
}
