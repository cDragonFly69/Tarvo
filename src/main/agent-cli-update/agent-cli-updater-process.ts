// Runs an agent CLI's own updater, stopping one that hangs without cutting off one that is slow.

import { runProcess, spawnProcess } from '@tavro/process-host'
import { getManagedNetworkIfConfigured } from '../network/managed/network-desktop'
import {
  AgentCliUpdateTimeoutError,
  boundedStepTimeoutMs,
  remainingBudgetMs,
  withStepDeadline
} from './agent-cli-update-deadline'
import {
  createProgressPercentReader,
  formatAgentCliUpdateDuration,
  type AgentCliUpdateProgressStage
} from './agent-cli-update-progress'
import {
  hasUncoveredUpdaterProxy,
  sanitizeAgentCliUpdaterEnvironment
} from './agent-cli-updater-environment'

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
  /** Absolute total deadline shared with the caller's update lifecycle. */
  deadlineMs?: number
  onProgress?: (percent: number, stage?: AgentCliUpdateProgressStage) => void
}

function budgetStoppedMessage(budgetMs: number): string {
  return `Stopped after ${formatAgentCliUpdateDuration(budgetMs)} without finishing. ${RETRY_HINT}`
}

function budgetExpiredRun(budgetMs: number): UpdaterRun {
  return {
    code: null,
    signal: null,
    stdout: '',
    stderr: '',
    timedOut: true,
    stoppedBecause: budgetStoppedMessage(budgetMs)
  }
}

export async function runAgentCliUpdater(spec: UpdaterSpec): Promise<UpdaterRun> {
  const startedAt = Date.now()
  const deadlineMs = Math.min(
    spec.deadlineMs ?? startedAt + UPDATER_MAX_MS,
    startedAt + UPDATER_MAX_MS
  )
  const budgetMs = Math.max(0, deadlineMs - startedAt)
  const budgetExhausted = (): boolean => remainingBudgetMs(deadlineMs) <= 0
  const runBudgeted = <T>(promise: Promise<T>, label: string): Promise<T> =>
    withStepDeadline(promise, Number.POSITIVE_INFINITY, deadlineMs, label)
  const runDirect = (): Promise<UpdaterRun> =>
    budgetExhausted()
      ? Promise.resolve(budgetExpiredRun(budgetMs))
      : runUpdater(
          { ...spec, env: sanitizeAgentCliUpdaterEnvironment(spec.env) },
          deadlineMs,
          budgetMs
        )
  const network = getManagedNetworkIfConfigured()
  if (!network || budgetExhausted()) {
    return runDirect()
  }
  if (!network.strictRoutingActive) {
    try {
      await runBudgeted(network.start(), 'Managed proxy startup')
    } catch (error) {
      console.warn('[agent-cli-update] Managed proxy unavailable; running updater directly:', error)
      return runDirect()
    }
    if (budgetExhausted()) {
      return runDirect()
    }
    const routingSupported = await runBudgeted(
      network.captureRoutingSupported(),
      'Capture routing check'
    ).catch((error: unknown) => {
      console.warn(
        '[agent-cli-update] Capture routing check failed; running updater directly:',
        error
      )
      return false
    })
    if (!routingSupported || budgetExhausted()) {
      return runDirect()
    }
    try {
      const policies = await runBudgeted(
        network.captureUpstreamPolicies(),
        'Capture routing policy'
      )
      if (hasUncoveredUpdaterProxy(spec.env, (value) => network.ownsEndpoint(value), policies)) {
        return runDirect()
      }
    } catch (error) {
      console.warn(
        '[agent-cli-update] Capture routing policy unavailable; running updater directly:',
        error
      )
      return runDirect()
    }
  }
  const activity: UpdaterDownloadActivity = { lastDownloadAt: -Infinity }
  let updaterStarted = false
  try {
    return await runBudgeted(
      network.withExecutorDownload(
        () => {
          activity.lastDownloadAt = performance.now()
          activity.onDownload?.()
        },
        (endpoint) => {
          updaterStarted = true
          if (budgetExhausted()) {
            return Promise.resolve(budgetExpiredRun(budgetMs))
          }
          return runUpdater(
            { ...spec, env: sanitizeAgentCliUpdaterEnvironment(spec.env, endpoint) },
            deadlineMs,
            budgetMs,
            activity
          )
        }
      ),
      'Managed proxy download'
    )
  } catch (error) {
    if (budgetExhausted()) {
      return budgetExpiredRun(budgetMs)
    }
    if (updaterStarted || network.strictRoutingActive) {
      // Strict protection stays fail-closed instead of falling back to a direct child.
      throw error
    }
    console.warn(
      '[agent-cli-update] Temporary proxy listener unavailable; running updater directly:',
      error
    )
    return runDirect()
  }
}

async function runUpdater(
  spec: UpdaterSpec,
  deadlineMs: number,
  budgetMs: number,
  activity?: UpdaterDownloadActivity
): Promise<UpdaterRun> {
  if (remainingBudgetMs(deadlineMs) <= 0) {
    return budgetExpiredRun(budgetMs)
  }
  const timeoutMs = Math.max(1, boundedStepTimeoutMs(UPDATER_MAX_MS, deadlineMs))
  const stop = new AbortController()
  let stoppedBecause: string | null = null
  let idle: ReturnType<typeof setTimeout> | undefined
  let afterExit: ReturnType<typeof setTimeout> | undefined
  let reportedPercent = 10
  const progressReaders = {
    stdout: createProgressPercentReader(),
    stderr: createProgressPercentReader()
  }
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
  const idleMessage = (): string =>
    `Stopped after ${UPDATER_IDLE_MS / 60_000} minutes without any output or download progress. ${RETRY_HINT}`
  const checkIdle = (): void => {
    const remaining = remainingBudgetMs(deadlineMs)
    if (remaining <= 0) {
      stopFor(budgetStoppedMessage(budgetMs))
      return
    }
    const downloadAge = activity ? performance.now() - activity.lastDownloadAt : Infinity
    if (downloadAge < UPDATER_IDLE_MS) {
      idle = setTimeout(checkIdle, Math.min(UPDATER_IDLE_MS - downloadAge, remaining))
      return
    }
    stopFor(idleMessage())
  }
  const scheduleIdle = (): void => {
    clearTimeout(idle)
    const remaining = remainingBudgetMs(deadlineMs)
    if (remaining <= 0) {
      stopFor(budgetStoppedMessage(budgetMs))
      return
    }
    if (remaining <= UPDATER_IDLE_MS) {
      idle = setTimeout(() => stopFor(budgetStoppedMessage(budgetMs)), remaining)
      return
    }
    idle = setTimeout(checkIdle, UPDATER_IDLE_MS)
  }
  const handleChunk = (stream: 'stdout' | 'stderr', chunk: Buffer | string): void => {
    scheduleIdle()
    if (!spec.onProgress) {
      return
    }
    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    const parsed = progressReaders[stream].read(text)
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
    const result = await withStepDeadline(
      runProcess(
        {
          ...spec,
          args: [...spec.args],
          // Updaters that probe stdin must see EOF instead of waiting on an open pipe.
          stdio: ['ignore', 'pipe', 'pipe'],
          timeoutMs,
          maxOutputBytes: OUTPUT_BYTES,
          terminationBarrier: true,
          signal: stop.signal,
          // Spawned here, as runProcess would, so its output and exit can be watched as they happen.
          launch: (launchSpec) => {
            const child = spawnProcess(launchSpec)
            child.stdout?.on('data', (chunk) => handleChunk('stdout', chunk))
            child.stderr?.on('data', (chunk) => handleChunk('stderr', chunk))
            child.once('exit', () => {
              clearTimeout(idle)
              const exitBudgetMs = remainingBudgetMs(deadlineMs)
              const exitCapped = exitBudgetMs <= AFTER_EXIT_MS
              afterExit = setTimeout(
                () =>
                  stopFor(
                    exitCapped
                      ? budgetStoppedMessage(budgetMs)
                      : 'The updater exited but left a process holding its output.'
                  ),
                Math.max(0, Math.min(AFTER_EXIT_MS, exitBudgetMs))
              )
            })
            scheduleIdle()
            return { child, withdrawPendingLaunch: () => {} }
          }
        },
        'tail'
      ),
      timeoutMs,
      deadlineMs,
      'Updater process'
    )
    const budgetStopped = stoppedBecause === budgetStoppedMessage(budgetMs)
    return {
      ...result,
      timedOut: result.timedOut || budgetStopped,
      stoppedBecause:
        result.timedOut || budgetStopped ? budgetStoppedMessage(budgetMs) : stoppedBecause
    }
  } catch (error: unknown) {
    if (error instanceof AgentCliUpdateTimeoutError) {
      stop.abort()
      return budgetExpiredRun(budgetMs)
    }
    throw error
  } finally {
    if (activity) {
      activity.onDownload = undefined
    }
    clearTimeout(idle)
    clearTimeout(afterExit)
  }
}
