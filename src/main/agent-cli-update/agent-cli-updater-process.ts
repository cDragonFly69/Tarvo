// Runs an agent CLI's own updater, stopping one that hangs without cutting off one that is slow.

import { runProcess, spawnProcess } from '@tavro/process-host'
import {
  getManagedNetwork,
  isManagedNetworkProtectionActive
} from '../network/managed/network-desktop'
import { managedProxyEnvironment } from '../network/managed/proxy-environment'
import {
  extractProgressPercent,
  type AgentCliUpdateProgressStage
} from './agent-cli-update-progress'

// One waiting on a prompt goes quiet; npm can also stay quiet while it installs, so this is generous.
export const UPDATER_IDLE_MS = 3 * 60_000
// A working update on a slow link can take minutes; past this it stops regardless.
export const UPDATER_MAX_MS = 10 * 60_000
// A child the updater left behind can hold its output open; its exit is what says it finished.
const AFTER_EXIT_MS = 5_000
const OUTPUT_BYTES = 64 * 1024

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
  if (!isManagedNetworkProtectionActive()) {
    return runUpdater(spec)
  }
  let lastDownloadAt = -Infinity
  return getManagedNetwork().withExecutorDownload(
    () => {
      lastDownloadAt = performance.now()
    },
    (endpoint) =>
      runUpdater(
        { ...spec, env: managedProxyEnvironment(spec.env, endpoint) },
        () => lastDownloadAt
      )
  )
}

async function runUpdater(spec: UpdaterSpec, lastDownloadAt?: () => number): Promise<UpdaterRun> {
  const stop = new AbortController()
  let stoppedBecause: string | null = null
  let idle: ReturnType<typeof setTimeout> | undefined
  let afterExit: ReturnType<typeof setTimeout> | undefined
  let reportedPercent = 10
  const stopFor = (reason: string): void => {
    stoppedBecause ??= reason
    stop.abort()
  }
  const checkIdle = (): void => {
    const downloadAge = lastDownloadAt ? performance.now() - lastDownloadAt() : Infinity
    if (downloadAge < UPDATER_IDLE_MS) {
      idle = setTimeout(checkIdle, UPDATER_IDLE_MS - downloadAge)
      return
    }
    stopFor(
      `Stopped after ${UPDATER_IDLE_MS / 60_000} minutes without any output or download progress.`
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
    const parsed = extractProgressPercent(text)
    if (parsed !== null) {
      const next = Math.min(92, Math.max(reportedPercent, parsed))
      if (next > reportedPercent) {
        reportedPercent = next
        spec.onProgress(reportedPercent, 'downloading')
      }
      return
    }
    if (reportedPercent < 82) {
      reportedPercent = Math.min(82, reportedPercent + 4)
      spec.onProgress(reportedPercent, 'downloading')
    }
  }
  spec.onProgress?.(reportedPercent, 'downloading')
  try {
    const result = await runProcess(
      {
        ...spec,
        args: [...spec.args],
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
        ? `Stopped after ${UPDATER_MAX_MS / 60_000} minutes without finishing.`
        : stoppedBecause
    }
  } finally {
    clearTimeout(idle)
    clearTimeout(afterExit)
  }
}
