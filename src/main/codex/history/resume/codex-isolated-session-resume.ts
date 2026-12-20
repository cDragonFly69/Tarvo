import { lstat, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import {
  isPerAccountManagedCodexHome,
  type AiVaultPrepareSessionResumeArgs
} from '../../../../shared/ai-vault/resume/ai-vault-resume-preparation'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import {
  AtomicNoReplaceUnsupportedError,
  copyCodexRolloutWithoutOverwrite
} from '../rollouts/codex-rollout-copy'
import {
  getSystemCodexHomePath,
  resolveTavroManagedCodexHomePath
} from '../../configuration/homes/codex-home-paths'
import {
  prepareTavroIsolatedCodexHomeForLaunch,
  resolveTavroIsolatedCodexHomePath
} from '../../configuration/homes/codex-isolated-home'
import { codexDatedRolloutRelativePath } from './codex-session-resume-home'
import { assertMatchingExistingTarget } from './codex-resume-rollout-install'

type LegacyResumeHomeOptions = {
  systemCodexHomePath?: string
  legacyCodexHomePath?: string
}

function allowedLegacyResumeHomes(options: LegacyResumeHomeOptions): string[] {
  const candidates = [
    options.systemCodexHomePath?.trim(),
    getSystemCodexHomePath(),
    resolveTavroManagedCodexHomePath(),
    options.legacyCodexHomePath?.trim(),
    resolveTavroIsolatedCodexHomePath()
  ]
  const result: string[] = []
  for (const candidate of candidates) {
    if (!candidate || parseWslUncPath(candidate) || isPerAccountManagedCodexHome(candidate)) {
      continue
    }
    if (!result.some((existing) => sameRuntimePath(existing, candidate))) {
      result.push(candidate)
    }
  }
  return result
}

function isAllowedLegacyResumeSourceHome(home: string, options: LegacyResumeHomeOptions): boolean {
  if (parseWslUncPath(home) || isPerAccountManagedCodexHome(home)) {
    return false
  }
  return allowedLegacyResumeHomes(options).some((candidate) => sameRuntimePath(candidate, home))
}

/** True only for the system home or Tavro's legacy shared mirror, never managed or WSL homes. */
export function isSystemOrLegacySharedCodexHome(
  home: string | null | undefined,
  options: LegacyResumeHomeOptions = {}
): boolean {
  const trimmed = home?.trim()
  if (!trimmed || parseWslUncPath(trimmed) || isPerAccountManagedCodexHome(trimmed)) {
    return false
  }
  return [
    options.systemCodexHomePath?.trim(),
    getSystemCodexHomePath(),
    resolveTavroManagedCodexHomePath(),
    options.legacyCodexHomePath?.trim()
  ].some((candidate) => candidate !== undefined && sameRuntimePath(candidate, trimmed))
}

/** Copies a legacy ~/.codex rollout into the isolated home; the source file stays untouched. */
export async function migrateLegacyCodexResumeIntoIsolatedHome(
  args: AiVaultPrepareSessionResumeArgs,
  options: LegacyResumeHomeOptions
): Promise<string | null> {
  if (parseWslUncPath(args.filePath)) {
    return null
  }
  const explicitSource = args.codexHome?.trim()
  if (explicitSource && !isAllowedLegacyResumeSourceHome(explicitSource, options)) {
    // Never hijack a managed account or WSL session into the system-default isolated home.
    return null
  }
  const relativePathFor = (home: string): string | null =>
    codexDatedRolloutRelativePath(join(home, 'sessions'), resolve(args.filePath))
  let sourceHome: string | null = explicitSource || null
  let relativePath: string | null = sourceHome ? relativePathFor(sourceHome) : null
  if (!sourceHome) {
    for (const home of allowedLegacyResumeHomes(options)) {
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
  const sourceCodexHome = options.systemCodexHomePath?.trim()
  const isolatedHome = await prepareTavroIsolatedCodexHomeForLaunch(
    sourceCodexHome ? { sourceCodexHome } : undefined
  )
  if (!relativePath) {
    if (sameRuntimePath(sourceHome, isolatedHome)) {
      return isolatedHome
    }
    throw new Error('Tavro could not safely map this legacy Codex rollout into the isolated home.')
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
