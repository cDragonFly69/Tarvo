import { chmod, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { AGY_MANAGED_CLI } from '../antigravity/agy-managed-runtime'
import {
  ANTIGRAVITY_DIRECT_DOWNLOAD_BUDGET_MS,
  ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS,
  ANTIGRAVITY_RETRY_DELAY_MS,
  ANTIGRAVITY_UPDATE_RETRY_HINT,
  downloadAntigravityArchive,
  sanitizeAntigravityErrorMessage,
  type AntigravityDownloadResult,
  type AntigravityUpdateProgress
} from './agent-cli-antigravity-download'
import { formatAgentCliUpdateDuration } from './agent-cli-update-progress'

/** Overall Antigravity update budget, kept below the renderer's 12-minute safety timeout. */
export const ANTIGRAVITY_UPDATE_BUDGET_MS = 9 * 60_000
const EXTRACT_TIMEOUT_MS = 60_000

/** Result of a successful direct install, matching the child updater's finished shape. */
export const DIRECT_ANTIGRAVITY_UPDATER_RUN = {
  code: 0,
  signal: null,
  stdout: '',
  stderr: '',
  timedOut: false,
  stoppedBecause: null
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
  options: { deadline?: number } = {}
): Promise<{ ok: true } | { ok: false; output: string } | null> {
  if (process.platform === 'win32' || !AGY_MANAGED_CLI.available()) {
    return null
  }
  onProgress(5, 'checking')
  await AGY_MANAGED_CLI.runtime.refreshPin?.(AbortSignal.timeout(15_000)).catch(() => undefined)
  const pin = AGY_MANAGED_CLI.runtime.pin()
  if (!pin || pin.format !== 'tar.gz' || !('archiveSha512' in pin)) {
    return null
  }
  const targetDir = dirname(realPath)
  let tempDir: string | undefined
  try {
    tempDir = await mkdtemp(join(targetDir, '.agy-update-'))
    const archivePath = join(tempDir, 'agy.tar.gz')
    const directDeadline = Math.min(
      Date.now() + ANTIGRAVITY_DIRECT_DOWNLOAD_BUDGET_MS,
      options.deadline ?? Infinity
    )
    const fallbackTotalBytes = pin.archiveBytes ?? 0
    let downloadResult: AntigravityDownloadResult = {
      ok: false,
      retryable: true,
      output: `Antigravity CLI download did not start. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
    }
    for (let attempt = 1; attempt <= ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS; attempt += 1) {
      const remainingMs = directDeadline - Date.now()
      if (remainingMs <= 0) {
        downloadResult = {
          ok: false,
          retryable: false,
          output: `Antigravity CLI download timed out after ${formatAgentCliUpdateDuration(ANTIGRAVITY_DIRECT_DOWNLOAD_BUDGET_MS)}. ${ANTIGRAVITY_UPDATE_RETRY_HINT}`
        }
        break
      }
      onProgress(8, 'downloading', {
        downloadedBytes: 0,
        ...(fallbackTotalBytes > 0 ? { totalBytes: fallbackTotalBytes } : {})
      })
      downloadResult = await downloadAntigravityArchive(
        pin.url,
        archivePath,
        fallbackTotalBytes,
        remainingMs,
        onProgress
      )
      if (downloadResult.ok) {
        break
      }
      await rm(archivePath, { force: true }).catch(() => undefined)
      if (!downloadResult.retryable) {
        return { ok: false, output: downloadResult.output }
      }
      if (attempt < ANTIGRAVITY_MAX_DOWNLOAD_ATTEMPTS) {
        await new Promise<void>((resolve) => setTimeout(resolve, ANTIGRAVITY_RETRY_DELAY_MS))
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
    onProgress(92, 'installing')
    const extract = await runProcess(
      {
        program: 'tar',
        args: ['-xzf', archivePath, '-C', tempDir],
        cwd: tempDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeoutMs: EXTRACT_TIMEOUT_MS
      },
      'tail'
    )
    if (extract.code !== 0) {
      return {
        ok: false,
        output:
          extract.stderr.trim() || extract.stdout.trim() || 'Failed to extract Antigravity archive.'
      }
    }
    const extracted = (await fileExists(join(tempDir, 'antigravity')))
      ? join(tempDir, 'antigravity')
      : (await fileExists(join(tempDir, 'agy')))
        ? join(tempDir, 'agy')
        : null
    if (!extracted) {
      return {
        ok: false,
        output: 'The Antigravity release archive did not contain an executable binary.'
      }
    }
    await chmod(extracted, 0o755)
    onProgress(96, 'installing')
    await rename(extracted, realPath)
    return { ok: true }
  } catch (error: unknown) {
    return {
      ok: false,
      output: sanitizeAntigravityErrorMessage(error)
    }
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export async function runDirectAntigravityUpdate(
  realPath: string,
  reportProgress: AntigravityUpdateProgress,
  options: { deadline?: number } = {}
): Promise<{ kind: 'ok' } | { kind: 'failed'; output: string } | { kind: 'fallback' }> {
  const direct = await updateAntigravityOwnCli(realPath, reportProgress, options)
  if (!direct) {
    return { kind: 'fallback' }
  }
  return direct.ok ? { kind: 'ok' } : { kind: 'failed', output: direct.output }
}
