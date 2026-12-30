import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import productIdentity from '../../../shared/product/product-identity.json'
import { withoutOrcaEnvironment } from '../../../shared/product/product-environment'
import {
  findTransport,
  getLegacyRuntimeMetadataPaths,
  getRuntimeMetadataPath,
  type RuntimeMetadata
} from '../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { runtimeAccessDeniedError } from '../connection/runtime-access-denied'
import { RuntimeClientError } from '../connection/types'

export function readMetadata(userDataPath: string): RuntimeMetadata {
  const metadataPath = getRuntimeMetadataPath(userDataPath)
  try {
    const metadata = readFirstAvailableMetadata(getRuntimeMetadataCandidates(userDataPath))
    if (!metadata || !findTransport(metadata, 'unix', 'named-pipe') || !metadata.authToken) {
      throw new RuntimeClientError(
        'runtime_unavailable',
        `Tavro runtime metadata is incomplete at ${metadataPath}`
      )
    }
    return metadata
  } catch (error) {
    if (error instanceof RuntimeClientError) {
      throw error
    }
    const denied = error instanceof Error ? runtimeAccessDeniedError(error, metadataPath) : null
    throw (
      denied ??
      new RuntimeClientError(
        'runtime_unavailable',
        `Could not read Tavro runtime metadata at ${metadataPath}. Start the Tavro app first.`
      )
    )
  }
}

// Offline admission and serve preflight treat a denied read as absent; status opts in to report it.
export function tryReadMetadata(
  userDataPath: string,
  { throwOnAccessDenied = false }: { throwOnAccessDenied?: boolean } = {}
): RuntimeMetadata | null {
  for (const metadataPath of getRuntimeMetadataCandidates(userDataPath)) {
    try {
      return JSON.parse(readFileSync(metadataPath, 'utf8')) as RuntimeMetadata | null
    } catch (error) {
      if (isMissingFile(error)) {
        continue
      }
      const denied =
        throwOnAccessDenied && error instanceof Error
          ? runtimeAccessDeniedError(error, metadataPath)
          : null
      if (denied && shouldReportDenial(metadataPath)) {
        throw denied
      }
      return null
    }
  }
  return null
}

function readFirstAvailableMetadata(paths: readonly string[]): RuntimeMetadata | null {
  let lastMissingError: unknown
  for (const path of paths) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as RuntimeMetadata | null
    } catch (error) {
      if (!isMissingFile(error)) {
        throw error
      }
      lastMissingError = error
    }
  }
  throw lastMissingError
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

function getRuntimeMetadataCandidates(
  userDataPath: string,
  platform: NodeJS.Platform = process.platform,
  homeDir = homedir()
): string[] {
  const currentPath = getRuntimeMetadataPath(userDataPath)
  const paths = [currentPath, ...getLegacyRuntimeMetadataPaths(userDataPath)]
  if (resolve(userDataPath) === resolve(getPlatformUserDataPath(platform, homeDir))) {
    for (const directoryName of productIdentity.compatibility.legacyRuntimeDataDirectories) {
      const legacyRoot = join(getPlatformDataRoot(platform, homeDir), directoryName)
      paths.push(...getLegacyRuntimeMetadataPaths(legacyRoot))
    }
  }
  return [...new Set(paths)]
}

function shouldReportDenial(path: string): boolean {
  const uid = process.getuid?.()
  // Windows has no uid to compare, and its EPERM can be a transient replace or an elevated run's file.
  if (uid === undefined) {
    return false
  }
  try {
    // Another user's file (e.g. left by sudo) is stale for us; a launch replaces it, as before.
    return statSync(path).uid === uid
  } catch {
    return true
  }
}

export function getDefaultUserDataPath(
  platform: NodeJS.Platform = process.platform,
  homeDir = homedir()
): string {
  const configuredPath = withoutOrcaEnvironment(process.env).TAVRO_USER_DATA_PATH
  if (configuredPath) {
    return configuredPath
  }
  return getPlatformUserDataPath(platform, homeDir)
}

/** The packaged app's own default profile, ignoring any CLI override. */
export function getPlatformUserDataPath(
  platform: NodeJS.Platform = process.platform,
  homeDir = homedir()
): string {
  return join(getPlatformDataRoot(platform, homeDir), productIdentity.compatibility.dataDirectory)
}

function getPlatformDataRoot(platform: NodeJS.Platform, homeDir: string): string {
  if (platform === 'darwin') {
    return join(homeDir, 'Library', 'Application Support')
  }
  if (platform === 'win32') {
    const appData = process.env.APPDATA
    if (!appData) {
      throw new RuntimeClientError(
        'runtime_unavailable',
        'APPDATA is not set, so the Tavro runtime metadata path cannot be resolved.'
      )
    }
    return appData
  }
  return process.env.XDG_CONFIG_HOME || join(homeDir, '.config')
}
