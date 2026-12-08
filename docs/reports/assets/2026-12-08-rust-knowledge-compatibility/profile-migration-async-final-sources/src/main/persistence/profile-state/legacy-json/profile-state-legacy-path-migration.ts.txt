import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { copyFile, link, mkdir, readFile, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  getLegacyTavroRootProfileDataFile,
  getTavroRootProfileDataFile
} from '../../../../shared/tavro-profiles/profile-state-storage-paths'
import {
  profileStateJsonExportPaths,
  profileStateJsonExportPathsAsync
} from './profile-state-export-path'
import {
  publishFileWithoutOverwrite,
  writeFileAtomically
} from '../../../filesystem/atomic-file-publication'
import { durableWriteTempPath, writeFileDurable } from '../../../filesystem/durable-file-write'
import { isPermissionError } from '../../../filesystem/permission-errors'
import { grantDirAclAsync } from '../../../windows/windows-directory-acl'
import {
  hasProfileStateAuthorityMarker,
  hasProfileStateAuthorityMarkerAsync
} from '../database/profile-state-authority-marker'
import {
  migrateProfileStateNames,
  resolveProfileMigrationSource,
  type ProfileMigrationResult,
  type ProfileMigrationStep,
  type ProfileMigrationSteps
} from './profile-state-migration-steps'

export function resolveLegacyProfileStateSource(currentPath: string, legacyPath: string): string {
  return runProfileMigrationSync(resolveProfileMigrationSource(currentPath, legacyPath))
}

export function resolveLegacyRootProfileStateDataFile(userDataPath: string): string {
  return resolveLegacyProfileStateSource(
    getTavroRootProfileDataFile(userDataPath),
    getLegacyTavroRootProfileDataFile(userDataPath)
  )
}

/** The synchronous entry is retained for recovery preflight before Electron ready. */
export function migrateLegacyProfileStateFileNames(profileId: string, userDataPath: string): void {
  runProfileMigrationSync(migrateProfileStateNames(profileId, userDataPath))
}

export async function migrateLegacyProfileStateFileNamesAsync(
  profileId: string,
  userDataPath: string
): Promise<void> {
  await runProfileMigration(migrateProfileStateNames(profileId, userDataPath))
}

export async function runProfileMigration<T>(steps: ProfileMigrationSteps<T>): Promise<T> {
  let step = steps.next()
  while (!step.done) {
    try {
      step = steps.next(await executeAsyncStep(step.value))
    } catch (error) {
      step = steps.throw(error)
    }
  }
  return step.value
}

function runProfileMigrationSync<T>(steps: ProfileMigrationSteps<T>): T {
  let step = steps.next()
  while (!step.done) {
    try {
      step = steps.next(executeSyncStep(step.value))
    } catch (error) {
      step = steps.throw(error)
    }
  }
  return step.value
}

function executeSyncStep(step: ProfileMigrationStep): ProfileMigrationResult {
  switch (step.kind) {
    case 'exists':
      return statSync(step.path, { throwIfNoEntry: false }) !== undefined
    case 'read':
      return readFileSync(step.path)
    case 'exports':
      return profileStateJsonExportPaths(step.path)
    case 'authority':
      return hasProfileStateAuthorityMarker(step.path)
    case 'mkdir':
      mkdirSync(step.path, { recursive: true, mode: 0o700 })
      return
    case 'remove':
      rmSync(step.path, { force: true })
      return
    case 'marker':
      writeFileAtomically(step.path, '1\n', { mode: 0o600 })
      return
    case 'copy':
      copyFileSync(step.source, step.target)
      return
    case 'publish':
      return publishFileWithoutOverwrite(step.source, step.target)
  }
}

async function executeAsyncStep(step: ProfileMigrationStep): Promise<ProfileMigrationResult> {
  switch (step.kind) {
    case 'exists':
      try {
        await stat(step.path)
        return true
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          return false
        }
        throw error
      }
    case 'read':
      return readFile(step.path)
    case 'exports':
      return profileStateJsonExportPathsAsync(step.path)
    case 'authority':
      return hasProfileStateAuthorityMarkerAsync(step.path)
    case 'mkdir':
      await mkdir(step.path, { recursive: true, mode: 0o700 })
      return
    case 'remove':
      await rm(step.path, { force: true })
      return
    case 'copy':
      await copyFile(step.source, step.target)
      return
    case 'marker':
      await withDirectoryPermissionRepair(step.path, () =>
        writeFileDurable(durableWriteTempPath(step.path), step.path, '1\n', 0o600)
      )
      return
    case 'publish':
      return withDirectoryPermissionRepair(step.target, async () => {
        try {
          await link(step.source, step.target)
          return true
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
            return false
          }
          throw error
        }
      })
  }
}

async function withDirectoryPermissionRepair<T>(
  path: string,
  operation: () => Promise<T>
): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (process.platform !== 'win32' || !isPermissionError(error)) {
      throw error
    }
    await grantDirAclAsync(dirname(path))
    return operation()
  }
}
