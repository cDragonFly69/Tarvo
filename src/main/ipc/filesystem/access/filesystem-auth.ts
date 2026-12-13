import { resolve } from 'node:path'
import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { PATH_OUTSIDE_ALLOWED_DIRECTORIES } from '../../../../shared/file-access/local-file-access'
import { getAllowedRoots } from './filesystem-allowed-roots'
import { isDescendantOrEqualExact } from '../../../filesystem/local-file-io/filesystem-path-containment'
import { createRustFileAuthClient } from './rust-file-auth-client'
import {
  ensureAuthorizedRootsCache,
  isPathAllowedByCanonicalRegisteredRoot,
  isRegisteredWorktreePath
} from '../../worktrees/removal/registered-worktree-roots-cache'

export const PATH_ACCESS_DENIED_MESSAGE = `${PATH_OUTSIDE_ALLOWED_DIRECTORIES}. If this blocks a legitimate workflow, please file a GitHub issue.`
/** Lazily share allowed roots across every check in one authorization. */
type AllowedRootsSnapshot = {
  /** Roots whose own links may be followed; exact roots are excluded. */
  getCanonicalizable: () => Promise<readonly string[]>
  /** Matched as spelled only: the Unicode-identity fallback would stat through a swapped root link. */
  exactRoots: readonly string[]
}

function createAllowedRootsSnapshot(
  store: RuntimeStore,
  extraRoots: readonly string[] = [],
  exactRoots: readonly string[] = []
): AllowedRootsSnapshot {
  let roots: Promise<readonly string[]> | undefined
  const getCanonicalizable = () =>
    (roots ??= getAllowedRoots(store).then((found) => [...found, ...extraRoots]))
  return { getCanonicalizable, exactRoots }
}

export async function isPathAllowed(
  targetPath: string,
  store: RuntimeStore,
  allowedRoots?: AllowedRootsSnapshot
): Promise<boolean> {
  const resolvedTarget = resolve(targetPath)
  if (
    (allowedRoots?.exactRoots ?? []).some((root) => isDescendantOrEqualExact(resolvedTarget, root))
  ) {
    return true
  }
  const canonicalizable = await (allowedRoots?.getCanonicalizable() ?? getAllowedRoots(store))
  const rustAuth = createRustFileAuthClient()
  for (const root of canonicalizable) {
    if (await rustAuth.isDescendantOrEqual(resolvedTarget, root)) {
      return true
    }
  }
  return false
}

export type ResolveAuthorizedPathOptions = {
  /** Canonicalize parents but preserve the leaf so delete/rename act on a symlink, not its destination. */
  preserveSymlink?: boolean
  /** Roots one caller owns outside the store (desktop: floating workspace; runtime: chat scratch). */
  extraRoots?: readonly string[]
  /** Roots that must contain the real target as spelled; a root later replaced by a link drops out. */
  exactRoots?: readonly string[]
}

export async function resolveAuthorizedPath(
  targetPath: string,
  store: RuntimeStore,
  options: ResolveAuthorizedPathOptions = {}
): Promise<string> {
  const resolvedTarget = resolve(targetPath)
  const allowedRoots = createAllowedRootsSnapshot(store, options.extraRoots, options.exactRoots)
  const canonicalizableRoots = await allowedRoots.getCanonicalizable()
  const rustAuth = createRustFileAuthClient()

  try {
    return await rustAuth.resolveAuthorizedPath({
      targetPath: resolvedTarget,
      canonicalizableRoots,
      exactRoots: allowedRoots.exactRoots,
      registeredWorktreeRoots: [],
      preserveSymlink: options.preserveSymlink
    })
  } catch (error) {
    if (!(error instanceof Error) || error.message !== PATH_ACCESS_DENIED_MESSAGE) {
      throw error
    }
  }

  let isWorktree =
    isRegisteredWorktreePath(resolvedTarget, store) ||
    (await isPathAllowedByCanonicalRegisteredRoot(resolvedTarget, undefined, store))
  if (!isWorktree) {
    await ensureAuthorizedRootsCache(store)
    isWorktree =
      isRegisteredWorktreePath(resolvedTarget, store) ||
      (await isPathAllowedByCanonicalRegisteredRoot(resolvedTarget, undefined, store))
  }
  if (!isWorktree) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }

  return rustAuth.resolveAuthorizedPath({
    targetPath: resolvedTarget,
    canonicalizableRoots,
    exactRoots: allowedRoots.exactRoots,
    registeredWorktreeRoots: [resolvedTarget],
    preserveSymlink: options.preserveSymlink
  })
}
