import { constants } from 'node:fs'
import { access, copyFile, readFile, rename, unlink } from 'node:fs/promises'
import { getDaemonArtifactHoldClaimPath } from '../../launch/daemon-spawner'
import { parseDaemonPidFile } from '../identity/daemon-pid-file-parse'

export async function retireOwnedPid(path: string, nonce: string): Promise<void> {
  await retireOwnedArtifact(path, (text) => {
    const record = parseDaemonPidFile(text)
    return record?.pid === process.pid && record.launchNonce === nonce
  })
}

export async function retireOwnedArtifact(
  path: string,
  owns: (text: string) => boolean
): Promise<void> {
  const claim = getDaemonArtifactHoldClaimPath(path)
  try {
    await rename(path, claim)
  } catch {
    return
  }
  try {
    if (owns(await readFile(claim, 'utf8'))) {
      await unlink(claim)
      return
    }
  } catch {
    // Preserve the evidence when ownership cannot be established.
  }
  try {
    await copyFile(claim, path, constants.COPYFILE_EXCL)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      return
    }
    try {
      await access(path)
    } catch {
      return
    }
  }
  await unlink(claim).catch((error: unknown) =>
    console.warn('Could not release daemon artifact claim', error)
  )
}
