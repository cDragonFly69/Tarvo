import type { ParsedDaemonPid } from '../endpoint/identity/daemon-pid-file-parse'
import type { TerminalDaemonLivenessReport } from './daemon-liveness-report'
import {
  confirmPtyProcessCeilingAsync,
  type PtyProcessCeilingState
} from '../../../shared/terminal/pty/native-process/pty-process-ceiling-state'
import type {
  RustDaemonHealthCheck,
  RustDaemonLifecycleClient,
  RustProcessLivenessVerdict
} from '../../rust-runtime/rust-daemon-lifecycle-client'
import { PROTOCOL_VERSION } from '../protocol/daemon-protocol-version'

export async function checkDaemonHealthViaRust(
  client: RustDaemonLifecycleClient,
  socketPath: string,
  tokenPath: string,
  protocolVersion = PROTOCOL_VERSION,
  timeoutMs?: number
): Promise<RustDaemonHealthCheck> {
  return client.checkHealth(socketPath, tokenPath, protocolVersion, timeoutMs)
}

export async function inspectDaemonRecordProcessViaRust(
  client: RustDaemonLifecycleClient,
  record: ParsedDaemonPid,
  platform: NodeJS.Platform = process.platform
): Promise<RustProcessLivenessVerdict> {
  return client.inspectPidRecord(record, platform)
}

const LIVE_DETAIL: Record<RustDaemonHealthCheck['verdict'], string> = {
  healthy: 'it answered its health check',
  'pty-spawn-unhealthy': 'it answered, but could not start a test terminal',
  rejected: "it answered, but refused this server's handshake",
  unreachable: ''
}

export type RustDaemonLivenessDependencies = {
  endpoint: () => { socketPath: string; tokenPath: string } | null
  readRecord: () => ParsedDaemonPid | null
  confirmCeiling?: (state: PtyProcessCeilingState | null) => PtyProcessCeilingState | null
  protocolVersion?: number
  timeoutMs?: number
  platform?: NodeJS.Platform
}

export async function readTerminalDaemonLivenessViaRust(
  client: RustDaemonLifecycleClient,
  deps: RustDaemonLivenessDependencies
): Promise<TerminalDaemonLivenessReport> {
  const endpoint = deps.endpoint()
  if (!endpoint) {
    return {
      verdict: 'unverifiable',
      pid: null,
      detail: 'this server has no terminal daemon provider',
      processCeiling: null
    }
  }
  const health = await checkDaemonHealthViaRust(
    client,
    endpoint.socketPath,
    endpoint.tokenPath,
    deps.protocolVersion ?? PROTOCOL_VERSION,
    deps.timeoutMs
  )
  const record = deps.readRecord()
  const pid = record?.pid ?? null
  const confirmCeiling = deps.confirmCeiling ?? confirmPtyProcessCeilingAsync
  if (health.verdict !== 'unreachable') {
    return {
      verdict: 'live',
      pid,
      detail: LIVE_DETAIL[health.verdict],
      processCeiling: await confirmCeiling(record?.processCeiling ?? null)
    }
  }
  if (!record) {
    return {
      verdict: 'unverifiable',
      pid: null,
      detail: 'it did not answer and left no process record',
      processCeiling: null
    }
  }
  const processState = await inspectDaemonRecordProcessViaRust(
    client,
    record,
    deps.platform ?? process.platform
  )
  return processState.status === 'exited'
    ? {
        verdict: 'exited',
        pid,
        detail: `pid ${record.pid} is gone; Tavro starts a new daemon with the next terminal`,
        processCeiling: null
      }
    : {
        verdict: 'unverifiable',
        pid,
        detail: `pid ${record.pid} ${processState.status === 'live' ? 'is running but did not answer' : 'could not be checked'}`,
        processCeiling: null
      }
}
