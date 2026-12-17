import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, lstat, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  appendCodexSessionHealAuditRecord,
  createCodexSessionBackfillAuditWriter
} from '../backfill/codex-session-backfill-audit'
import {
  AtomicNoReplaceUnsupportedError,
  copyCodexRolloutWithoutOverwrite
} from '../rollouts/codex-rollout-copy'
import { linkCodexRolloutUnlessHeld } from '../rollouts/codex-rollout-deletion-guard'

export async function materializeCodexRolloutForResume(
  sourcePath: string,
  targetPath: string,
  auditLogPath: string,
  copyOnly = false
): Promise<void> {
  const sourceStat = await lstat(sourcePath)
  if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
    throw new Error('Legacy rollout source is not a regular file.')
  }
  // A cleanup deleting every name of this rollout would miss one installed meanwhile.
  if (
    (await linkCodexRolloutUnlessHeld(sourcePath, () =>
      installRollout(sourcePath, targetPath, copyOnly)
    )) === 'held'
  ) {
    throw new Error('This rollout is being deleted with its workspace.')
  }

  const summary = {
    stopped: false,
    scannedFiles: 1,
    linkedFiles: 0,
    copiedFiles: 0,
    skippedExistingFiles: 0,
    skippedUnexpectedFiles: 0,
    skippedSymlinkFiles: 0,
    skippedUnsupportedFilesystemFiles: 0,
    failedDirectories: 0,
    failedFiles: 0,
    failedHealAuditRecords: 0
  }
  await appendCodexSessionHealAuditRecord(
    createCodexSessionBackfillAuditWriter(auditLogPath),
    summary,
    { action: 'targeted-resume', source: sourcePath, target: targetPath }
  )
}

async function installRollout(
  sourcePath: string,
  targetPath: string,
  copyOnly = false
): Promise<void> {
  await mkdir(dirname(targetPath), { recursive: true })
  if (copyOnly) {
    try {
      const outcome = await copyCodexRolloutWithoutOverwrite(sourcePath, targetPath)
      if (outcome === 'existing') {
        await assertMatchingExistingTarget(sourcePath, targetPath)
      }
    } catch (copyError) {
      if (copyError instanceof AtomicNoReplaceUnsupportedError) {
        throw new Error('The target filesystem cannot safely install this rollout.', {
          cause: copyError
        })
      }
      throw copyError
    }
    return
  }
  try {
    await link(sourcePath, targetPath)
  } catch (linkError) {
    if (isExistsError(linkError)) {
      await assertMatchingExistingTarget(sourcePath, targetPath)
    } else {
      try {
        const outcome = await copyCodexRolloutWithoutOverwrite(sourcePath, targetPath)
        if (outcome === 'existing') {
          await assertMatchingExistingTarget(sourcePath, targetPath)
        }
      } catch (copyError) {
        if (copyError instanceof AtomicNoReplaceUnsupportedError) {
          throw new Error('The target filesystem cannot safely install this rollout.', {
            cause: copyError
          })
        }
        throw copyError
      }
    }
  }
}

export async function assertMatchingExistingTarget(
  sourcePath: string,
  targetPath: string
): Promise<void> {
  const [sourceStat, targetStat] = await Promise.all([lstat(sourcePath), lstat(targetPath)])
  if (
    !targetStat.isFile() ||
    targetStat.isSymbolicLink() ||
    sourceStat.size !== targetStat.size ||
    ((sourceStat.dev !== targetStat.dev || sourceStat.ino !== targetStat.ino) &&
      (await fileDigest(sourcePath)) !== (await fileDigest(targetPath)))
  ) {
    throw new Error('A different rollout already occupies the real-home target path.')
  }
}

async function fileDigest(filePath: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer)
  }
  return hash.digest('hex')
}

function isExistsError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'EEXIST'
}
