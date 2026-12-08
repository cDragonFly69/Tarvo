import { readFileSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import {
  getLegacyRuntimeMetadataPaths,
  getRuntimeMetadataPath,
  type RuntimeMetadata
} from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { writeSecureJsonFile } from '../../../../shared/secure-storage/secure-file'

export function writeRuntimeMetadata(userDataPath: string, metadata: RuntimeMetadata): void {
  const metadataPath = getRuntimeMetadataPath(userDataPath)
  writeSecureJsonFile(metadataPath, metadata)
  for (const legacyPath of getLegacyRuntimeMetadataPaths(userDataPath)) {
    writeSecureJsonFile(legacyPath, metadata)
  }
}

/** Only an absent current file permits discovery through a legacy filename. */
export async function readRuntimeMetadataAsync(
  userDataPath: string
): Promise<RuntimeMetadata | null> {
  for (const candidate of [
    getRuntimeMetadataPath(userDataPath),
    ...getLegacyRuntimeMetadataPaths(userDataPath)
  ]) {
    try {
      const metadata: RuntimeMetadata = JSON.parse(await readFile(candidate, 'utf-8'))
      return metadata
    } catch (error) {
      if (!isMissingFile(error)) {
        throw error
      }
    }
  }
  return null
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/** Clear only matching startup pid/runtimeId so old-process teardown cannot erase updater handoff metadata.
 * Capture both synchronously before shutdown awaits; teardown globals may already describe a replacement. */
export function clearRuntimeMetadataIfOwned(
  userDataPath: string,
  ownedPid: number,
  ownedRuntimeId: string
): void {
  for (const candidate of [
    getRuntimeMetadataPath(userDataPath),
    ...getLegacyRuntimeMetadataPaths(userDataPath)
  ]) {
    let metadata: RuntimeMetadata
    try {
      metadata = JSON.parse(readFileSync(candidate, 'utf-8'))
    } catch (error) {
      if (isMissingFile(error)) {
        continue
      }
      throw error
    }
    if (metadata.pid === ownedPid && metadata.runtimeId === ownedRuntimeId) {
      rmSync(candidate, { force: true })
    }
  }
}
