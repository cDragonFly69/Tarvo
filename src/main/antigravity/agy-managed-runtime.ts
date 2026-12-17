// Tavro's own agy is the build Google's own installer downloads, verified by the sha512 its manifest
// publishes. Why not that installer: it is unpinned and `agy install` edits shell profiles and PATH.

import { rename } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { fetchMainHttpClientProxied } from '../network/http-client'
import type { ManagedAgentCli, ManagedRuntimePin } from '../node-runtime/managed-runtime-release'
import { followLatestRelease } from '../node-runtime/managed-runtime-latest-release'
import { requireRuntimeAnswersVersion } from '../node-runtime/managed-runtime-version-check'
import { runtimeDownloadBytes } from '../node-runtime/runtime-download-size'
import { isMuslHost } from '../node-runtime/linux-libc-probe'
import { parseCliVersion } from '../../shared/app-lifecycle/identity/app-version'

const LABEL = 'Antigravity'
const MANIFESTS = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests'
const BUILDS = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/'
// Tavro updates its copy itself; agy's own updater would replace it unverified.
const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }

const manifestSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  // Parsed, so a `..` segment can't climb out of Google's folder.
  url: z
    .string()
    .url()
    .refine((url) => new URL(url).href.startsWith(BUILDS)),
  sha512: z
    .string()
    .regex(/^[a-f0-9]{128}$/i)
    .transform((hex) => hex.toLowerCase())
})

/** The manifest naming this host's build; null where Google ships none. */
export function agyManifestPlatform(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  musl: boolean = isMuslHost()
): string | null {
  const cpu = arch === 'x64' ? 'amd64' : arch === 'arm64' ? 'arm64' : null
  if (!cpu) {
    return null
  }
  if (platform === 'darwin' || platform === 'win32') {
    return `${platform === 'darwin' ? 'darwin' : 'windows'}_${cpu}`
  }
  return platform === 'linux' ? `linux_${cpu}${musl ? '_musl' : ''}` : null
}

const agyCommand = (): string => (process.platform === 'win32' ? 'agy.exe' : 'agy')

export type AgyReleaseFetch = (url: string, init?: RequestInit) => Promise<Response>

/** Resolves Google's latest agy release through the caller's proxy-aware fetcher. */
export async function fetchAgyReleasePin(
  fetchImpl: AgyReleaseFetch,
  signal?: AbortSignal,
  options: {
    platform?: NodeJS.Platform
    arch?: string
    musl?: boolean
    downloadBytes?: (url: string, label: string, signal?: AbortSignal) => Promise<number>
  } = {}
): Promise<ManagedRuntimePin | null> {
  const platform = options.platform ?? process.platform
  const target = agyManifestPlatform(
    platform,
    options.arch ?? process.arch,
    options.musl ?? isMuslHost()
  )
  if (!target) {
    return null
  }
  const response = await fetchImpl(`${MANIFESTS}/${target}.json`, {
    headers: { Accept: 'application/json' },
    signal
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(`${LABEL} release lookup failed (${response.status})`)
  }
  const { version, url, sha512 } = manifestSchema.parse(await response.json())
  // As Google's installer does, the download's name says what it is: a bare exe, or a tar.gz.
  const format = new URL(url).pathname.endsWith(platform === 'win32' ? '.exe' : '.tar.gz')
    ? platform === 'win32'
      ? 'file'
      : 'tar.gz'
    : null
  if (!format) {
    throw new Error(`${LABEL} ${version} is published in a form Tavro can't install: ${url}`)
  }
  const measure =
    options.downloadBytes ??
    ((targetUrl, label, fetchSignal) =>
      runtimeDownloadBytes(targetUrl, label, fetchSignal, { proxy: true }))
  return {
    version,
    url,
    archiveSha512: sha512,
    archiveBytes: await measure(url, LABEL, signal),
    format,
    executables: [agyCommand()]
  }
}

async function fetchLatestPin(signal?: AbortSignal): Promise<ManagedRuntimePin | null> {
  return fetchAgyReleasePin(fetchMainHttpClientProxied, signal)
}

const executable = (folder: string): string => join(folder, agyCommand())

// The archive names its binary `antigravity`; terminals given Tavro's folder on PATH run `agy`.
async function nameAgy(folder: string): Promise<void> {
  if (process.platform !== 'win32') {
    await rename(join(folder, 'antigravity'), executable(folder)).catch((error: unknown) => {
      throw new Error(`The ${LABEL} download has no antigravity program.`, { cause: error })
    })
  }
}

export const AGY_MANAGED_CLI: ManagedAgentCli = {
  runtime: {
    label: LABEL,
    // Apart from the legacy ACP server's `agent-runtimes/antigravity`.
    root: (dataDirectory) => join(dataDirectory, 'agent-runtimes', 'agy'),
    ...followLatestRelease(fetchLatestPin),
    prepare: nameAgy,
    validate: (folder, pin, signal) =>
      requireRuntimeAnswersVersion(
        executable(folder),
        LABEL,
        pin.version,
        (answered) => parseCliVersion(answered) === pin.version,
        signal,
        AGY_ENV
      )
  },
  available: () => agyManifestPlatform() !== null,
  executable,
  standsInFor: 'agy'
}
