import { loadRustInprocessModule } from '../rust-runtime/rust-inprocess-module'
import { rustEvaluateCommandLineRecoveryHealth } from './rust-windows-metadata-client'

/** Warn once when our own command line is empty: self permits a limited query handle, while other processes may deny one. No PEB fallback may restore address-space reads after a refused kernel query. */
type CommandLineRow = { pid: number; commandLine?: string }

let warned = false

/** Never throws: the caller is a native addon callback, where an escape kills the host. */
export function reportWindowsCommandLineRecoveryHealth(rows: CommandLineRow[]): void {
  if (!warned) {
    void loadRustInprocessModule()
      .then(() => warnIfCommandLinesAreRefused(rows))
      .catch(() => {})
  }
}

function warnIfCommandLinesAreRefused(rows: CommandLineRow[]): void {
  if (warned) {
    return
  }
  const health = rustEvaluateCommandLineRecoveryHealth(process.pid, rows)
  // No self row is a different failure, and the caller's own guard rejects it.
  if (!health.shouldWarn) {
    return
  }
  warned = true
  console.warn(
    '[windows-process-table] command-line recovery is refused on this host: the querying ' +
      'process has no command line of its own, so NtQueryInformationProcess' +
      '(ProcessCommandLineInformation) is failing for every process. Agent identity matching ' +
      'falls back to image names. A hooked ntdll that does not know class 60 is the usual cause.',
    { processes: health.processes, withCommandLine: health.withCommandLine }
  )
}
