// Runs an agent CLI's own updater, stopping one that hangs without cutting off one that is slow.

import { runProcess, spawnProcess } from '@tavro/process-host'
import { getManagedNetworkIfConfigured } from '../network/managed/network-desktop'
import {
  extractProgressPercent,
  type AgentCliUpdateProgressStage
} from './agent-cli-update-progress'
import { sanitizeAgentCliUpdaterEnvironment } from './agent-cli-updater-environment'

// One waiting on a prompt goes quiet; npm can also stay quiet while it installs, so this is generous.
export const UPDATER_IDLE_MS = 3 * 60_000
// A working update on a slow link can take minutes; past this it stops regardless.
export const UPDATER_MAX_MS = 10 * 60_000
// A child the updater left behind can hold its output open; its exit is what says it finished.
const AFTER_EXIT_MS = 5_000
const OUTPUT_BYTES = 64 * 1024
const DOWNLOAD_HEARTBEAT_MS = 1_000
const DOWNLOAD_PROGRESS_CAP = 82
const RETRY_HINT =
  'Check your network or proxy settings, then try again or run the update command in a terminal.'

type UpdaterDownloadActivity = {
  lastDownloadAt: number
  onDownload?: () => void
}

export type UpdaterRun = Awaited<ReturnType<typeof runProcess>> & {
  /** Why Tavro stopped it, in the words the failure dialog shows; null when it ended on its own. */
  stoppedBecause: string | null
}

type UpdaterSpec = {
  program: string
  args: readonly string[]
  cwd: string
  env: Record<string, string>
  onProgress?: (percent: number, stage?: AgentCliUpdateProgressStage) => void
}

export async function runAgentCliUpdater(spec: UpdaterSpec): Promise<UpdaterRun> {
  const network = getManagedNetworkIfConfigured()
  if (!network || (!network.protectionActive && !network.capturePolicySupportedSync())) {
    return runUpdater({ ...spec, env: sanitizeAgentCliUpdaterEnvironment(spec.env) })
  }
  if (!network.protectionActive) {
    try {
      await network.start()
    } catch (error) {
      console.warn('[agent-cli-update] Managed proxy unavailable; running updater directly:', error)
      return runUpdater({ ...spec, env: sanitizeAgentCliUpdaterEnvironment(spec.env) })
    }
  }
  const activity: UpdaterDownloadActivity = { lastDownloadAt: -Infinity }
  return network.withExecutorDownload(
    () => {
      activity.lastDownloadAt = performance.now()
      activity.onDownload?.()
    },
    (endpoint) =>
      runUpdater({ ...spec, env: sanitizeAgentCliUpdaterEnvironment(spec.env, endpoint) }, activity)
  )
}

async function runUpdater(
  spec: UpdaterSpec,
  activity?: UpdaterDownloadActivity
): Promise<UpdaterRun> {
  const stop = new AbortController()
  let stoppedBecause: string | null = null
  let idle: ReturnType<typeof setTimeout> | undefined
  let afterExit: ReturnType<typeof setTimeout> | undefined
  let reportedPercent = 10
  let progressTail = ''
  let lastDownloadReportAt = -Infinity
  const reportDownloadHeartbeat = (): void => {
    const now = performance.now()
    if (now - lastDownloadReportAt < DOWNLOAD_HEARTBEAT_MS) {
      return
    }
    lastDownloadReportAt = now
    if (!spec.onProgress || reportedPercent >= DOWNLOAD_PROGRESS_CAP) {
      return
    }
    reportedPercent = Math.min(DOWNLOAD_PROGRESS_CAP, reportedPercent + 1)
    spec.onProgress(reportedPercent, 'downloading')
  }
  if (activity) {
    activity.onDownload = reportDownloadHeartbeat
  }
  const stopFor = (reason: string): void => {
    stoppedBecause ??= reason
    stop.abort()
  }
  const checkIdle = (): void => {
    const downloadAge = activity ? performance.now() - activity.lastDownloadAt : Infinity
    if (downloadAge < UPDATER_IDLE_MS) {
      idle = setTimeout(checkIdle, UPDATER_IDLE_MS - downloadAge)
      return
    }
    stopFor(
      `Stopped after ${UPDATER_IDLE_MS / 60_000} minutes without any output or download progress. ${RETRY_HINT}`
    )
  }
  const quiet = (): void => {
    clearTimeout(idle)
    idle = setTimeout(checkIdle, UPDATER_IDLE_MS)
  }
  const handleChunk = (chunk: Buffer | string): void => {
    quiet()
    if (!spec.onProgress) {
      return
    }
    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    const parsed = extractProgressPercent(progressTail + text)
    // Carry only a trailing number so a percentage split across chunks still parses.
    const trailingNumber = /(?:^|\D)(\d{1,3}(?:\.\d{1,3})?)\s*$/.exec(text)
    progressTail = parsed === null ? (trailingNumber?.[1] ?? '') : ''
    if (parsed !== null) {
      const next = Math.min(92, Math.max(reportedPercent, parsed))
      if (next > reportedPercent) {
        reportedPercent = next
        spec.onProgress(reportedPercent, 'downloading')
      }
      return
    }
    if (reportedPercent < DOWNLOAD_PROGRESS_CAP) {
      reportedPercent = Math.min(DOWNLOAD_PROGRESS_CAP, reportedPercent + 4)
      spec.onProgress(reportedPercent, 'downloading')
    }
  }
  spec.onProgress?.(reportedPercent, 'downloading')
  try {
    const result = await runProcess(
      {
        ...spec,
        args: [...spec.args],
        // Updaters that probe stdin must see EOF instead of waiting on an open pipe.
        stdio: ['ignore', 'pipe', 'pipe'],
        timeoutMs: UPDATER_MAX_MS,
        maxOutputBytes: OUTPUT_BYTES,
        terminationBarrier: true,
        signal: stop.signal,
        // Spawned here, as runProcess would, so its output and exit can be watched as they happen.
        launch: (launchSpec) => {
          const child = spawnProcess(launchSpec)
          child.stdout?.on('data', handleChunk)
          child.stderr?.on('data', handleChunk)
          child.once('exit', () => {
            clearTimeout(idle)
            afterExit = setTimeout(
              () => stopFor('The updater exited but left a process holding its output.'),
              AFTER_EXIT_MS
            )
          })
          quiet()
          return { child, withdrawPendingLaunch: () => {} }
        }
      },
      'tail'
    )
    return {
      ...result,
      stoppedBecause: result.timedOut
        ? `Stopped after ${UPDATER_MAX_MS / 60_000} minutes without finishing. ${RETRY_HINT}`
        : stoppedBecause
    }
  } finally {
    if (activity) {
      activity.onDownload = undefined
    }
    clearTimeout(idle)
    clearTimeout(afterExit)
  }
}
