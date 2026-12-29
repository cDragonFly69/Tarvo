import { runProcess } from '@tavro/process-host'
import { windowsPowerShellPath } from '@tavro/process-host/windows-system-binary'
import { loadRustInprocessModule } from '../rust-runtime/rust-inprocess-module'
import type { WindowsProcessRow } from './windows-process-table'
import { rustParseWindowsCimProcessRows } from './rust-windows-metadata-client'

/** CIM fallback for hosts without a usable native binding, including older relay deployments. Windows 11/1486-process measurement: 1.36s and 4.8MiB, bounded at 3s/8MiB. */

const WINDOWS_CIM_QUERY_TIMEOUT_MS = 3_000
const WINDOWS_CIM_MAX_OUTPUT_BYTES = 8 * 1024 * 1024

// CommandLine may contain CR/LF; JSON prevents arguments from masquerading as list-form row fields.
const POWERSHELL_PROCESS_QUERY =
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ' +
  'Get-CimInstance -ClassName Win32_Process -Property CommandLine,Name,ParentProcessId,ProcessId | ' +
  'Select-Object CommandLine,Name,ParentProcessId,ProcessId | ' +
  'ConvertTo-Json -Compress'

export function parseWindowsCimProcessRows(stdout: string): WindowsProcessRow[] | null {
  return rustParseWindowsCimProcessRows(stdout)
}

/** Reject failures: an empty table would falsely prove process trees dead. */
export async function readWindowsProcessRowsWithCim(): Promise<WindowsProcessRow[]> {
  const result = await runProcess({
    program: windowsPowerShellPath(),
    args: ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_PROCESS_QUERY],
    timeoutMs: WINDOWS_CIM_QUERY_TIMEOUT_MS,
    maxOutputBytes: WINDOWS_CIM_MAX_OUTPUT_BYTES
  })
  if (result.timedOut || result.code !== 0) {
    throw new Error(
      `windows process table CIM scan failed (code=${result.code} timedOut=${result.timedOut})`
    )
  }
  await loadRustInprocessModule()
  const rows = parseWindowsCimProcessRows(result.stdout)
  if (!rows || rows.length === 0) {
    throw new Error('windows process table CIM scan returned no rows')
  }
  return rows
}
