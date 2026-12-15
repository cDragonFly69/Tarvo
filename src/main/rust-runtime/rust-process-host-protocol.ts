export type RustPtyProcessRow = {
  pid: number
  pgid: number
  tty: string
  state?: string
}

export type RustTerminalProcessRow = {
  pid: number
  ppid: number
  pgid: number
  tpgid: number
  stat: string
  command: string
}

export type RustLsofDirectoryOutcome = {
  unused: boolean
  unavailable: boolean
  pids: number[]
}

export type RustLsofSocketOutcome = {
  status: 'lsof' | 'unavailable' | 'cleanup_unconfirmed'
  pids: number[]
}

export type RustWindowsTreeKillOutcome = {
  terminated: boolean
  exitCode: number | null
  timedOut: boolean
}

export type ProcessHostRequest =
  | { op: 'capture_pty_process_table'; root_pid: number; timeout_ms?: number }
  | { op: 'read_linux_session_id'; pid: number }
  | {
      op: 'probe_pty_foreground_group'
      root_pid: number
      pts_name: string
      current_pid?: number
      timeout_ms?: number
    }
  | { op: 'read_terminal_ps'; args: string[]; timeout_ms?: number }
  | { op: 'read_terminal_process_rows'; root_pid: number; timeout_ms?: number }
  | { op: 'probe_lsof_directory'; directory: string; timeout_ms?: number }
  | { op: 'probe_lsof_unix_socket'; socket_path: string; timeout_ms?: number }
  | { op: 'terminate_windows_process_tree'; root_pid: number; timeout_ms?: number }
  | { op: 'probe_system_pty_limit'; timeout_ms?: number }

export type ProcessHostResponse = {
  ok: boolean
  rawOutput?: string
  ptyRows?: RustPtyProcessRow[]
  sessionId?: number
  pgid?: number
  tty?: string
  terminalRows?: RustTerminalProcessRow[]
  lsofDirectory?: RustLsofDirectoryOutcome
  lsofSocket?: RustLsofSocketOutcome
  windowsTreeKill?: RustWindowsTreeKillOutcome
  ptyLimit?: number
  error?: string
}
