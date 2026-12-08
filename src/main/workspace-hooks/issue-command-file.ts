// .tavro/issue-command is local; tavro.yaml supplies the tracked project default.
import { readFile, mkdir, writeFile, rm, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { fileIdentityKey } from '../filesystem/file-identity-key'
import { loadHooks } from './hooks'
import type { GitRuntimeOptions } from '../git/command-runner/git-runtime-options'
import { checkIgnoredPaths } from '../git/source-control/ignores/check-ignored-paths'
import { listTrackedPathSpecs } from '../git/source-control/mutations/discard-changes'
import {
  guardWslUncPathAccess,
  WslDistroStoppedError,
  WslDistroUnverifiableError
} from '../wsl/filesystem/wsl-unc-access-gate'

type IssueCommandGitOptions = GitRuntimeOptions | (() => GitRuntimeOptions)

const TAVRO_DIR = '.tavro'
const LEGACY_TAVRO_DIR = '.orca'
const ISSUE_COMMAND_FILENAME = 'issue-command'
const issueCommandOperations = new Map<string, Promise<void>>()

export function getIssueCommandFilePath(repoPath: string): string {
  return join(repoPath, TAVRO_DIR, ISSUE_COMMAND_FILENAME)
}

export async function getSharedIssueCommand(repoPath: string): Promise<string | null> {
  return (await loadHooks(repoPath))?.issueCommand?.trim() || null
}

export type ResolvedIssueCommand = {
  localContent: string | null
  sharedContent: string | null
  effectiveContent: string | null
  localFilePath: string
  source: 'local' | 'shared' | 'none'
  /** Set only once Git confirms the local file is not committed; a committed file came from the repo. */
  localUntracked?: true
}

export function readIssueCommand(repoPath: string): Promise<ResolvedIssueCommand> {
  return runKeyedSerializedOperation(issueCommandOperations, fileIdentityKey(repoPath), () =>
    readIssueCommandState(repoPath)
  )
}

async function readIssueCommandState(repoPath: string): Promise<ResolvedIssueCommand> {
  const filePath = getIssueCommandFilePath(repoPath)
  const legacyFilePath = getLegacyIssueCommandFilePath(repoPath)
  const { current, legacy } = await readLocalIssueCommands(repoPath)
  const localFilePath = current !== null ? filePath : legacy !== null ? legacyFilePath : filePath
  const localContent = (current ?? legacy)?.trim() || null
  const sharedContent = await getSharedIssueCommand(repoPath)
  const effectiveContent = localContent ?? sharedContent

  return {
    localContent,
    sharedContent,
    effectiveContent,
    localFilePath,
    source: localContent ? 'local' : sharedContent ? 'shared' : 'none'
  }
}

async function readOptionalTextFile(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

async function readLocalIssueCommands(repoPath: string) {
  const filePath = getIssueCommandFilePath(repoPath)
  const legacyPath = getLegacyIssueCommandFilePath(repoPath)
  const [current, legacy] = await Promise.all([
    readOptionalTextFile(filePath),
    readOptionalTextFile(legacyPath)
  ])
  if (current !== null && legacy !== null && current.trim() !== legacy.trim()) {
    throw new Error(
      `Both ${filePath} and legacy ${legacyPath} exist with different contents. Keep one local issue command.`
    )
  }
  return { current, legacy }
}

/**
 * `readIssueCommand` that never starts a stopped WSL distro for a background read (E9): its
 * `\\wsl.localhost` touch is refused with the unreachable result. `wakeWslDistro` is a launch, a
 * user act that may start it.
 */
export async function readIssueCommandUnlessWslStopped(
  repoPath: string,
  options: { wakeWslDistro?: boolean; gitOptions?: IssueCommandGitOptions } = {}
): Promise<ResolvedIssueCommand & { status?: 'error'; refusedWslDistro?: string }> {
  try {
    return await guardWslUncPathAccess(
      repoPath,
      async () => {
        const result = await readIssueCommand(repoPath)
        // Only launches gate on trust, so Settings renders skip the Git spawn.
        if (
          result.source === 'local' &&
          options.wakeWslDistro &&
          (await isIssueCommandUntracked(
            repoPath,
            options.gitOptions,
            dirname(result.localFilePath) === join(repoPath, LEGACY_TAVRO_DIR)
              ? LEGACY_TAVRO_DIR
              : TAVRO_DIR
          ))
        ) {
          return { ...result, localUntracked: true as const }
        }
        return result
      },
      { wake: options.wakeWslDistro === true }
    )
  } catch (error) {
    if (error instanceof WslDistroStoppedError || error instanceof WslDistroUnverifiableError) {
      return {
        status: 'error',
        localContent: null,
        sharedContent: null,
        effectiveContent: null,
        localFilePath: getIssueCommandFilePath(repoPath),
        source: 'none',
        // Names the distro so the editor can stay read-only and re-read once it runs.
        refusedWslDistro: error.distro
      }
    }
    throw error
  }
}

/**
 * `writeIssueCommand` that refuses a stopped WSL distro's repo unless the user is saving their own
 * edit (`wakeWslDistro`): a write the user never made must not start it or replace a hidden file.
 */
export async function writeIssueCommandUnlessWslStopped(
  repoPath: string,
  content: string,
  gitOptions: IssueCommandGitOptions,
  options: { wakeWslDistro?: boolean } = {}
): Promise<void> {
  await guardWslUncPathAccess(repoPath, () => writeIssueCommand(repoPath, content, gitOptions), {
    wake: options.wakeWslDistro === true,
    // A host-path repo whose Git runs in WSL starts the distro through the ignore check a save
    // runs; clearing runs no Git, so it leaves the options unresolved.
    wslDistro: content.trim() ? gitWslDistro(gitOptions) : undefined
  })
}

function gitWslDistro(gitOptions: IssueCommandGitOptions): string | undefined {
  try {
    return (typeof gitOptions === 'function' ? gitOptions() : gitOptions).wslDistro
  } catch {
    // A runtime awaiting repair resolves no Git distro; the path still gates UNC repos.
    return undefined
  }
}

/** Empty content removes the local override so the shared project command applies. */
export function writeIssueCommand(
  repoPath: string,
  content: string,
  options: IssueCommandGitOptions = {}
): Promise<void> {
  return runKeyedSerializedOperation(issueCommandOperations, fileIdentityKey(repoPath), () =>
    writeIssueCommandState(repoPath, content, options)
  )
}

async function writeIssueCommandState(
  repoPath: string,
  content: string,
  options: IssueCommandGitOptions
): Promise<void> {
  const filePath = getIssueCommandFilePath(repoPath)
  const trimmed = content.trim()

  try {
    const legacyPath = getLegacyIssueCommandFilePath(repoPath)
    const { current, legacy } = await readLocalIssueCommands(repoPath)
    const hasCurrent = current !== null
    const hasLegacy = legacy !== null
    if (hasCurrent && hasLegacy) {
      if (!(await isIssueCommandUntracked(repoPath, options, LEGACY_TAVRO_DIR))) {
        throw new Error(`Refusing to replace tracked legacy issue command ${legacyPath}.`)
      }
      await rm(legacyPath)
    } else if (!hasCurrent && hasLegacy) {
      if (!(await isIssueCommandUntracked(repoPath, options, LEGACY_TAVRO_DIR))) {
        throw new Error(`Refusing to move tracked legacy issue command ${legacyPath}.`)
      }
      const tavroDir = join(repoPath, TAVRO_DIR)
      await mkdir(tavroDir, { recursive: true })
      await rename(legacyPath, filePath)
    }

    if (!trimmed) {
      await rm(filePath, { force: true })
      return
    }

    const tavroDir = join(repoPath, TAVRO_DIR)
    await mkdir(tavroDir, { recursive: true })
    if (!(await isIssueCommandIgnoredByGit(repoPath, options))) {
      await ensureTavroDirIgnored(repoPath)
    }
    await writeFile(filePath, `${trimmed}\n`, 'utf-8')
  } catch (err) {
    console.error('[hooks] Failed to write issue command:', err)
    throw err
  }
}

async function isIssueCommandUntracked(
  repoPath: string,
  options: IssueCommandGitOptions = {},
  directory = TAVRO_DIR
): Promise<boolean> {
  try {
    const tracked = await listTrackedPathSpecs(
      repoPath,
      [`${directory}/${ISSUE_COMMAND_FILENAME}`],
      typeof options === 'function' ? options() : options
    )
    return tracked.length === 0
  } catch (error) {
    // Folder workspaces have no Git, so nothing can be committed; any other failure still asks.
    return error instanceof Error && /not a git repository/i.test(error.message)
  }
}

function getLegacyIssueCommandFilePath(repoPath: string): string {
  return join(repoPath, LEGACY_TAVRO_DIR, ISSUE_COMMAND_FILENAME)
}

/** Consult Git before changing shared ignore rules for a private override. */
async function isIssueCommandIgnoredByGit(
  repoPath: string,
  options: IssueCommandGitOptions = {}
): Promise<boolean> {
  try {
    const issueCommandPath = `${TAVRO_DIR}/${ISSUE_COMMAND_FILENAME}`
    const ignored = await checkIgnoredPaths(
      repoPath,
      [issueCommandPath],
      // Runtime repair must not block saving or clearing the local override.
      typeof options === 'function' ? options() : options
    )
    return ignored.includes(issueCommandPath)
  } catch {
    // Preserve the existing ignore-file fallback if Git cannot inspect the rules.
    return false
  }
}

async function ensureTavroDirIgnored(repoPath: string): Promise<void> {
  const gitignorePath = join(repoPath, '.gitignore')
  try {
    const content = (await readOptionalTextFile(gitignorePath)) ?? ''
    if (/^\.tavro\/?$/m.test(content)) {
      return
    }
    const separator = !content || content.endsWith('\n') ? '' : '\n'
    await writeFile(gitignorePath, `${content}${separator}.tavro\n`, 'utf-8')
  } catch {
    console.warn('[hooks] Could not update .gitignore to exclude .tavro')
  }
}
