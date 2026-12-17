import { lstat, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { AiVaultPrepareSessionResumeArgs } from '../../../../shared/ai-vault/resume/ai-vault-resume-preparation'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import {
  AtomicNoReplaceUnsupportedError,
  copyCodexRolloutWithoutOverwrite
} from '../rollouts/codex-rollout-copy'
import { getSystemCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { prepareTavroIsolatedCodexHomeForLaunch } from '../../configuration/homes/codex-isolated-home'
import { codexDatedRolloutRelativePath } from './codex-session-resume-home'
import { assertMatchingExistingTarget } from './codex-resume-rollout-install'

/** Copies a legacy ~/.codex rollout into the isolated home; the source file stays untouched. */
export async function migrateLegacyCodexResumeIntoIsolatedHome(
  args: AiVaultPrepareSessionResumeArgs,
  options: { systemCodexHomePath?: string }
): Promise<string | null> {
  const systemHome = options.systemCodexHomePath?.trim() || getSystemCodexHomePath()
  const fallbackSystemHome = getSystemCodexHomePath()
  const explicitSource = args.codexHome?.trim()
  const relativePathFor = (home: string): string | null =>
    codexDatedRolloutRelativePath(join(home, 'sessions'), resolve(args.filePath))
  let sourceHome: string | null = explicitSource || null
  let relativePath: string | null = sourceHome ? relativePathFor(sourceHome) : null
  if (!sourceHome) {
    for (const home of [systemHome, fallbackSystemHome]) {
      const candidate = relativePathFor(home)
      if (candidate) {
        sourceHome = home
        relativePath = candidate
        break
      }
    }
  }
  if (!sourceHome) {
    return null
  }
  const isolatedHome = prepareTavroIsolatedCodexHomeForLaunch()
  if (!relativePath) {
    return sameRuntimePath(sourceHome, isolatedHome) ? isolatedHome : null
  }
  const targetPath = join(isolatedHome, 'sessions', relativePath)
  try {
    const targetInfo = await lstat(targetPath)
    if (targetInfo.isFile() && !targetInfo.isSymbolicLink()) {
      return isolatedHome
    }
    if (targetInfo.isSymbolicLink()) {
      // Never resume through a symlinked rollout that could write into another home.
      throw new Error('The isolated Codex rollout path is a symbolic link.')
    }
    throw new Error('The isolated Codex rollout path is not a regular file.')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      throw error
    }
  }
  const sourceInfo = await lstat(resolve(args.filePath))
  if (!sourceInfo.isFile() || sourceInfo.isSymbolicLink()) {
    throw new Error('Legacy rollout source is not a regular file.')
  }
  await mkdir(dirname(targetPath), { recursive: true })
  try {
    const outcome = await copyCodexRolloutWithoutOverwrite(resolve(args.filePath), targetPath)
    if (outcome === 'existing') {
      await assertMatchingExistingTarget(resolve(args.filePath), targetPath)
    }
  } catch (error) {
    if (error instanceof AtomicNoReplaceUnsupportedError) {
      throw new Error('The isolated Codex home cannot safely install this rollout.', {
        cause: error
      })
    }
    throw error
  }
  return isolatedHome
}

function sameRuntimePath(left: string, right: string): boolean {
  return normalizeRuntimePathForComparison(left) === normalizeRuntimePathForComparison(right)
}
