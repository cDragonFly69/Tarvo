import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { chmod, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { getMainHttpClient } from '../network/http-client'
import { AGY_MANAGED_CLI } from '../antigravity/agy-managed-runtime'
import type { AgentCliUpdateProgressStage } from './agent-cli-update-progress'

const DOWNLOAD_TIMEOUT_MS = 8 * 60_000
const EXTRACT_TIMEOUT_MS = 2 * 60_000

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(
    (entry) => entry.isFile(),
    () => false
  )
}

/**
 * Updates a user-installed macOS/Linux `agy` binary directly from Google's signed manifest via
 * Tavro's proxy-aware HTTP client with byte-level progress, SHA-512 verification, and atomic rename.
 * Returns null when direct install is inapplicable so the caller falls back to `agy update`.
 */
export async function updateAntigravityOwnCli(
  realPath: string,
  onProgress: (percent: number, stage?: AgentCliUpdateProgressStage) => void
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
  const tempDir = await mkdtemp(join(targetDir, '.agy-update-'))
  const archivePath = join(tempDir, 'agy.tar.gz')
  try {
    onProgress(8, 'downloading')
    const response = await getMainHttpClient().fetch(pin.url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined)
      return {
        ok: false,
        output: `Antigravity CLI download failed (HTTP ${response.status}).`
      }
    }
    const headerLength = Number(response.headers.get('content-length') ?? 0)
    const totalBytes =
      Number.isFinite(headerLength) && headerLength > 0 ? headerLength : (pin.archiveBytes ?? 0)
    const hash = createHash('sha512')
    const writer = createWriteStream(archivePath)
    let received = 0
    let lastReported = 8
    const reader = response.body.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        if (!value || value.byteLength === 0) {
          continue
        }
        hash.update(value)
        if (!writer.write(value)) {
          await new Promise<void>((resolve, reject) => {
            writer.once('drain', resolve)
            writer.once('error', reject)
          })
        }
        received += value.byteLength
        if (totalBytes > 0) {
          const nextPercent = Math.min(86, 8 + Math.round((received / totalBytes) * 78))
          if (nextPercent > lastReported) {
            lastReported = nextPercent
            onProgress(nextPercent, 'downloading')
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        writer.once('error', reject)
        writer.end(() => resolve())
      })
    } finally {
      reader.releaseLock()
    }
    onProgress(88, 'verifying')
    const digest = hash.digest('hex').toLowerCase()
    if (digest !== pin.archiveSha512) {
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
      output: error instanceof Error ? error.message : String(error)
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function runDirectAntigravityUpdate(
  realPath: string,
  reportProgress: (percent: number, stage?: AgentCliUpdateProgressStage) => void
): Promise<{ kind: 'ok' } | { kind: 'failed'; output: string } | { kind: 'fallback' }> {
  const direct = await updateAntigravityOwnCli(realPath, reportProgress)
  if (!direct) {
    return { kind: 'fallback' }
  }
  return direct.ok ? { kind: 'ok' } : { kind: 'failed', output: direct.output }
}
