// Installs Antigravity CLI natively from Google's signed manifest through the proxy-aware fetcher.

import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, win32 } from 'node:path'
import { fetchAgyReleasePin } from '../antigravity/agy-managed-runtime'
import {
  downloadFailureMessage,
  downloadVerifiedArchive,
  extractRuntimeArchive
} from '../node-runtime/runtime-archive-download'
import type { ProxyCliInstallFetch } from './proxy-cli-install-network'
import { ProxyCliInstallRunError } from './proxy-cli-install-process'

const LABEL = 'Antigravity CLI'
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000
const EXTRACT_TIMEOUT_MS = 120_000
const CONNECT_TIMEOUT_MS = 30_000

async function measureDownloadBytes(
  fetchImpl: ProxyCliInstallFetch,
  url: string,
  signal?: AbortSignal
): Promise<number> {
  const head = await fetchImpl(url, {
    method: 'HEAD',
    redirect: 'follow',
    cache: 'no-store',
    signal
  })
  if (!head.ok) {
    await head.body?.cancel().catch(() => undefined)
    throw new ProxyCliInstallRunError(
      'downloadFailed',
      `${LABEL} download size lookup failed (${head.status}).`
    )
  }
  const encoding = head.headers.get('content-encoding')?.trim().toLowerCase() || 'identity'
  const length = Number(head.headers.get('content-length'))
  if (encoding === 'identity' && Number.isSafeInteger(length) && length > 0) {
    return length
  }
  const ranged = await fetchImpl(url, {
    headers: { Range: 'bytes=0-0', 'Accept-Encoding': 'identity' },
    redirect: 'follow',
    signal
  })
  await ranged.body?.cancel().catch(() => undefined)
  const total = Number(ranged.headers.get('content-range')?.match(/^bytes 0-0\/(\d+)$/)?.[1])
  if (ranged.status !== 206 || !Number.isSafeInteger(total) || total <= 0) {
    throw new ProxyCliInstallRunError('downloadFailed', `${LABEL} download size is unknown.`)
  }
  return total
}

function installDirectory(env: Record<string, string>, platform: NodeJS.Platform): string {
  const home = env.HOME?.trim() || env.USERPROFILE?.trim() || homedir()
  if (platform === 'win32') {
    const localAppData = Object.entries(env)
      .find(([key]) => key.toUpperCase() === 'LOCALAPPDATA')?.[1]
      ?.trim()
    return localAppData && win32.isAbsolute(localAppData)
      ? join(localAppData, 'agy', 'bin')
      : join(home, 'AppData', 'Local', 'agy', 'bin')
  }
  return join(home, '.local', 'bin')
}

async function findExtractedBinary(root: string): Promise<string | null> {
  const names = new Set(['antigravity', 'agy'])
  const candidates = [root]
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (entry.isDirectory()) {
      candidates.push(join(root, entry.name))
    }
  }
  for (const directory of candidates) {
    for (const name of names) {
      const path = join(directory, name)
      if (
        await lstat(path).then(
          (entry) => entry.isFile(),
          () => false
        )
      ) {
        return path
      }
    }
  }
  return null
}

export async function installAntigravityCli(options: {
  fetch: ProxyCliInstallFetch
  env: Record<string, string>
  platform?: NodeJS.Platform
  arch?: string
  signal: AbortSignal
  onPhase?: (phase: 'downloading' | 'installing') => void
  onBytes?: (downloadedBytes: number, totalBytes: number | null) => void
}): Promise<{ version: string }> {
  const platform = options.platform ?? process.platform
  const timer = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  const signal = AbortSignal.any([options.signal, timer])
  const timeoutError = (): ProxyCliInstallRunError =>
    new ProxyCliInstallRunError('timedOut', `Downloading ${LABEL} timed out.`)
  let pin: Awaited<ReturnType<typeof fetchAgyReleasePin>>
  try {
    pin = await fetchAgyReleasePin(options.fetch, signal, {
      platform,
      arch: options.arch,
      downloadBytes: (url, _label, downloadSignal) =>
        measureDownloadBytes(options.fetch, url, downloadSignal)
    })
  } catch (error) {
    if (options.signal.aborted) {
      throw options.signal.reason ?? error
    }
    if (timer.aborted) {
      throw timeoutError()
    }
    if (error instanceof ProxyCliInstallRunError) {
      throw error
    }
    throw new ProxyCliInstallRunError(
      'downloadFailed',
      error instanceof Error ? error.message : String(error),
      { cause: error }
    )
  }
  if (!pin || pin.format === 'zip' || pin.format === undefined) {
    throw new ProxyCliInstallRunError(
      'unsupportedPlatform',
      `${LABEL} is not available on ${platform} ${options.arch ?? process.arch}.`
    )
  }
  const directory = installDirectory(options.env, platform)
  await mkdir(directory, { recursive: true })
  const staging = join(directory, `.tavro-agy-${process.pid}-${randomUUID()}`)
  await mkdir(staging, { recursive: true })
  const archivePath = join(staging, basename(new URL(pin.url).pathname) || 'agy-download')
  const extractDir = join(staging, 'extract')
  const executableName = platform === 'win32' ? 'agy.exe' : 'agy'
  const target = join(directory, executableName)
  try {
    options.onPhase?.('downloading')
    try {
      await downloadVerifiedArchive(
        {
          label: LABEL,
          url: pin.url,
          ...('archiveSha512' in pin
            ? { archiveSha512: pin.archiveSha512 }
            : { archiveSha256: pin.archiveSha256 }),
          maxArchiveBytes: pin.archiveBytes
        },
        archivePath,
        options.fetch,
        signal,
        undefined,
        (bytes) => options.onBytes?.(bytes, pin.archiveBytes),
        CONNECT_TIMEOUT_MS
      )
    } catch (error) {
      if (options.signal.aborted) {
        throw options.signal.reason ?? error
      }
      if (timer.aborted) {
        throw timeoutError()
      }
      throw new ProxyCliInstallRunError('downloadFailed', downloadFailureMessage(LABEL, error), {
        cause: error
      })
    }
    options.onBytes?.(pin.archiveBytes, pin.archiveBytes)
    options.onPhase?.('installing')
    let downloadedBinary: string
    if (pin.format === 'file') {
      downloadedBinary = archivePath
    } else {
      await mkdir(extractDir, { recursive: true })
      const extraction = await extractRuntimeArchive(
        { label: LABEL },
        archivePath,
        extractDir,
        signal,
        EXTRACT_TIMEOUT_MS
      )
      if (options.signal.aborted) {
        throw options.signal.reason ?? new Error('Aborted')
      }
      if (extraction.code !== 0 || extraction.timedOut) {
        const detail = (extraction.stderr || extraction.stdout).trim()
        throw new ProxyCliInstallRunError(
          'installFailed',
          `Couldn't unpack the ${LABEL} download.${detail ? ` ${detail}` : ''}`
        )
      }
      const binary = await findExtractedBinary(extractDir)
      if (!binary) {
        throw new ProxyCliInstallRunError(
          'installFailed',
          `The ${LABEL} download has no antigravity program.`
        )
      }
      downloadedBinary = binary
    }
    await rm(target, { force: true })
    await rename(downloadedBinary, target)
    if (platform !== 'win32') {
      await chmod(target, 0o755)
    }
    return { version: pin.version }
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
