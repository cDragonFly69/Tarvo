import {
  inProcessDeadlineAllowanceMs,
  inProcessSliceMs,
  runPsInProcess
} from '../../../shared/process-observation/darwin/libproc-process-table'
import { parseProcessTable, type ProcessTableRow } from './pty-process-table-parser'
import { captureProcessTableViaRust } from './rust-process-tree-probe'

export const DESCENDANT_SNAPSHOT_TIMEOUT_MS = 1_000

export type ProcessTableCapture = {
  rows: ProcessTableRow[]
  /** Start boundary of the scan that produced rows, never a later consumer's time. */
  capturedAtMs: number
}

export type ProcessTableReader = {
  (timeoutMs?: number): Promise<ProcessTableCapture>
  /** Time the reader may spend in process before giving ps its whole timeout; outer deadlines add it. Absent: none. */
  deadlineAllowanceMs?: (timeoutMs: number) => number
}

const DESCENDANT_PS_ARGS = ['-axo', 'pid=,ppid=,pgid=,tpgid=,stat=,lstart=']

export const readFreshProcessTable: ProcessTableReader = Object.assign(readFreshProcessTableOnce, {
  deadlineAllowanceMs: inProcessDeadlineAllowanceMs
})

async function readFreshProcessTableOnce(
  timeoutMs = DESCENDANT_SNAPSHOT_TIMEOUT_MS
): Promise<ProcessTableCapture> {
  // Stamp before ps starts so a capture-second PID cannot appear older after a clock rollover.
  const capturedAtMs = Date.now()
  // Pin lstart’s locale so delayed identity checks parse it consistently.
  const env = { ...process.env, LANG: 'C', LC_ALL: 'C' }
  // Registered now, so no native read submitted before this request serves it; a stalled one leaves ps its full timeout.
  const inProcess = await runPsInProcess(DESCENDANT_PS_ARGS, {
    env,
    timeoutMs: inProcessSliceMs(timeoutMs),
    callerRunsPs: true
  })
  if (inProcess && !inProcess.timedOut) {
    return { rows: parseProcessTable(inProcess.stdout, { stat: true }), capturedAtMs }
  }
  const rustCapture = await captureProcessTableViaRust(timeoutMs)
  return { rows: rustCapture.rows, capturedAtMs }
}
