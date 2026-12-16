import { chmod, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { AGY_MANAGED_CLI } from '../antigravity/agy-managed-runtime'
import {
  ANTIGRAVITY_DIRECT_DOWNLOAD_BUDGET_MS,
  ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS,
  ANTIGRAVITY_RETRY_DELAY_MS,
  ANTIGRAVITY_UPDATE_RETRY_HINT,
  createAntigravityDownloadCheckpoint,
  downloadAntigravityArchive,
  type AntigravityDownloadResult,
  type AntigravityUpdateProgress
} from './agent-cli-antigravity-download'
import {
  AgentCliUpdateTimeoutError,
  boundedStepTimeoutMs,
  remainingBudgetMs,
  withStepDeadline
} from './agent-cli-update-deadline'
import { formatAgentCliUpdateDuration } from './agent-cli-update-progress'
import { redactAgentCliUpdateCredentials } from './agent-cli-update-redaction'

/** Overall Antigravity update budget, kept below the renderer's 12-minute safety timeout. */
export const ANTIGRAVITY_UPDATE_BUDGET_MS = 9 * 60_000
const EXTRACT_TIMEOUT_MS = 60_000
const INSTALL_STEP_TIMEOUT_MS = 30_000

/** Result of a successful direct install, matching the child updater's finished shape. */
export const DIRECT_ANTIGRAVITY_UPDATER_RUN = {
  code: 0,
  signal: null,
  stdout: '',
  stderr: '',
  timedOut: false,
  stoppedBecause: null
}

function budgetExpiredOutput(): string {
  return `Antigravity CLI update timed out before finishing. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
}

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(
    (entry) => entry.isFile(),
    () => false
  )
}

/**
 * Updates a user-installed macOS/Linux `agy` binary directly from Google's signed manifest via
 * Tavro's proxy-aware HTTP client with byte-level progress, SHA-512 verification, and atomic rename.
 * Returns null only when direct install is inapplicable so the caller falls back to `agy update`.
 */
export async function updateAntigravityOwnCli(
  realPath: string,
  onProgress: AntigravityUpdateProgress,
  options: { deadlineMs?: number } = {}
): Promise<{ ok: true } | { ok: false; output: string } | null> {
  const { deadlineMs } = options
  if (process.platform === 'win32' || !AGY_MANAGED_CLI.available()) {
    return null
  }
  const initialBudget = remainingBudgetMs(deadlineMs)
  if (initialBudget <= 0) {
    return { ok: false, output: budgetExpiredOutput() }
  }
  onProgress(5, 'checking')
  const lookupTimeoutMs = Math.max(1, Math.min(15_000, initialBudget))
  await withStepDeadline(
    AGY_MANAGED_CLI.runtime.refreshPin?.(AbortSignal.timeout(lookupTimeoutMs)) ?? Promise.resolve(),
    15_000,
    deadlineMs,
    'Antigravity release lookup'
  ).catch(() => undefined)
  if (remainingBudgetMs(deadlineMs) <= 0) {
    return { ok: false, output: budgetExpiredOutput() }
  }
  const pin = AGY_MANAGED_CLI.runtime.pin()
  if (!pin || pin.format !== 'tar.gz' || !('archiveSha512' in pin)) {
    return null
  }
  const targetDir = dirname(realPath)
  let tempDir: string | undefined
  try {
    tempDir = await withStepDeadline(
      mkdtemp(join(targetDir, '.agy-update-')),
      INSTALL_STEP_TIMEOUT_MS,
      deadlineMs,
      'Antigravity temp directory'
    )
    const archivePath = join(tempDir, 'agy.tar.gz')
    const directBudgetMs = Math.min(
      ANTIGRAVITY_DIRECT_DOWNLOAD_BUDGET_MS,
      remainingBudgetMs(deadlineMs)
    )
    const directDeadline = Date.now() + directBudgetMs
    const fallbackTotalBytes = pin.archiveBytes ?? 0
    const downloadStartedAt = Date.now()
    const checkpoint = createAntigravityDownloadCheckpoint()
    let downloadResult: AntigravityDownloadResult = {
      ok: false,
      retryable: true,
      output: `Antigravity CLI download did not start. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
    }
    for (let attempt = 1; attempt <= ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS; attempt += 1) {
      const remainingMs = Math.min(directDeadline - Date.now(), remainingBudgetMs(deadlineMs))
      if (remainingMs <= 0) {
        downloadResult = {
          ok: false,
          retryable: false,
          output: `Antigravity CLI download timed out after ${formatAgentCliUpdateDuration(directBudgetMs)}. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
        }
        break
      }
      if (checkpoint.bytes === 0) {
        onProgress(8, 'downloading', {
          downloadedBytes: 0,
          ...(fallbackTotalBytes > 0 ? { totalBytes: fallbackTotalBytes } : {})
        })
      } else if (fallbackTotalBytes > 0) {
        const resumedPercent = Math.min(
          86,
          8 + Math.round((checkpoint.bytes / fallbackTotalBytes) * 78)
        )
        onProgress(resumedPercent, 'downloading', {
          downloadedBytes: checkpoint.bytes,
          totalBytes: fallbackTotalBytes
        })
      }
      downloadResult = await downloadAntigravityArchive(
        pin.url,
        archivePath,
        fallbackTotalBytes,
        remainingMs,
        onProgress,
        {
          checkpoint,
          ...(attempt > 1 ? { downloadStartedAt } : {})
        }
      )
      if (downloadResult.ok) {
        break
      }
      if (!downloadResult.retryable) {
        return { ok: false, output: downloadResult.output }
      }
      if (attempt < ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS) {
        const retryDelayMs = Math.min(
          ANTIGRAVITY_RETRY_DELAY_MS,
          Math.max(0, directDeadline - Date.now()),
          remainingBudgetMs(deadlineMs)
        )
        if (retryDelayMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs))
        }
      }
    }
    if (!downloadResult.ok) {
      return { ok: false, output: downloadResult.output }
    }
    onProgress(88, 'verifying')
    if (downloadResult.digest !== pin.archiveSha512) {
      return {
        ok: false,
        output: 'Antigravity CLI download failed SHA-512 integrity verification.'
      }
    }
    if (remainingBudgetMs(deadlineMs) <= 0) {
      return { ok: false, output: budgetExpiredOutput() }
    }
    onProgress(92, 'installing')
    const extractTimeoutMs = boundedStepTimeoutMs(EXTRACT_TIMEOUT_MS, deadlineMs)
    if (extractTimeoutMs <= 0) {
      return { ok: false, output: budgetExpiredOutput() }
    }
    const extract = await withStepDeadline(
      runProcess(
        {
          program: 'tar',
          args: ['-xzf', archivePath, '-C', tempDir],
          cwd: tempDir,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeoutMs: extractTimeoutMs
        },
        'tail'
      ),
      extractTimeoutMs,
      deadlineMs,
      'Antigravity archive extraction'
    )
    if (extract.code !== 0) {
      return {
        ok: false,
        output: extract.timedOut
          ? `Antigravity CLI archive extraction timed out. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
          : extract.stderr.trim() ||
            extract.stdout.trim() ||
            'Failed to extract Antigravity archive.'
      }
    }
    const extractionName = (await withStepDeadline(
      fileExists(join(tempDir, 'antigravity')),
      INSTALL_STEP_TIMEOUT_MS,
      deadlineMs,
      'Antigravity binary check'
    ))
      ? 'antigravity'
      : (await withStepDeadline(
            fileExists(join(tempDir, 'agy')),
            INSTALL_STEP_TIMEOUT_MS,
            deadlineMs,
            'Antigravity binary check'
          ))
        ? 'agy'
        : null
    if (!extractionName) {
      return {
        ok: false,
        output: 'The Antigravity release archive did not contain an executable binary.'
      }
    }
    const extracted = join(tempDir, extractionName)
    await withStepDeadline(
      chmod(extracted, 0o755),
      INSTALL_STEP_TIMEOUT_MS,
      deadlineMs,
      'Antigravity binary permissions'
    )
    if (remainingBudgetMs(deadlineMs) <= 0) {
      return { ok: false, output: budgetExpiredOutput() }
    }
    onProgress(96, 'installing')
    await withStepDeadline(
      rename(extracted, realPath),
      INSTALL_STEP_TIMEOUT_MS,
      deadlineMs,
      'Antigravity binary install'
    )
    return { ok: true }
  } catch (error: unknown) {
    const message = redactAgentCliUpdateCredentials(error)
    return {
      ok: false,
      output:
        error instanceof AgentCliUpdateTimeoutError
          ? `${message} ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
          : message
    }
  } finally {
    if (tempDir) {
      const cleanupTimeoutMs = boundedStepTimeoutMs(INSTALL_STEP_TIMEOUT_MS, deadlineMs)
      if (cleanupTimeoutMs <= 0) {
        void rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
      } else {
        await withStepDeadline(
          rm(tempDir, { recursive: true, force: true }),
          cleanupTimeoutMs,
          undefined,
          'Antigravity temp cleanup'
        ).catch(() => undefined)
      }
    }
  }
}

export async function runDirectAntigravityUpdate(
  realPath: string,
  reportProgress: AntigravityUpdateProgress,
  options: { deadlineMs?: number } = {}
): Promise<{ kind: 'ok' } | { kind: 'failed'; output: string } | { kind: 'fallback' }> {
  const direct = await updateAntigravityOwnCli(realPath, reportProgress, options)
  if (!direct) {
    return { kind: 'fallback' }
  }
  return direct.ok ? { kind: 'ok' } : { kind: 'failed', output: direct.output }
}
