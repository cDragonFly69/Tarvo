// Persistent Tavro-owned CODEX_HOME for Codex launches that would otherwise write to ~/.codex.
// Shares auth, config and user resources; never links sessions, history or state databases.

import { join } from 'node:path'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { getSystemCodexHomePath, getTavroUserDataPath } from './codex-home-paths'
import { prepareIsolatedHomeOffMain } from '../../trust/project-trust/codex-project-trust-worker-client'

/** Path only; callers that must stay side-effect free use this. */
export function resolveTavroIsolatedCodexHomePath(): string {
  return join(getTavroUserDataPath(), 'codex-home')
}

export function isTavroIsolatedCodexHomePath(path: string | null | undefined): boolean {
  const trimmed = path?.trim()
  if (!trimmed) {
    return false
  }
  return (
    normalizeRuntimePathForComparison(trimmed) ===
    normalizeRuntimePathForComparison(resolveTavroIsolatedCodexHomePath())
  )
}

export async function getTavroIsolatedCodexHomePath(): Promise<string> {
  const targetHome = resolveTavroIsolatedCodexHomePath()
  await prepareIsolatedHomeOffMain(targetHome)
  return targetHome
}

export async function prepareTavroIsolatedCodexHomeForLaunch(options?: {
  sourceCodexHome?: string
}): Promise<string> {
  const targetHome = resolveTavroIsolatedCodexHomePath()
  const sourceHome = options?.sourceCodexHome?.trim() || getSystemCodexHomePath()
  await prepareIsolatedHomeOffMain(targetHome, sourceHome)
  return targetHome
}
