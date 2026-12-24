import { botsRootFolder } from '../../bots/bot-home'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'

function foldedPath(path: string): string {
  return normalizeRuntimePathForComparison(path).replace(/\/+$/, '').toLowerCase()
}

/** A coordinator chat lives in a bot home under `~/.tavro/bots/<name>` (or the profile's bots root).
 *  Project workspaces, including ones a bot later dispatches, stay outside that root. */
export function isBotCoordinatorWorkspace(
  paths: readonly string[] | undefined,
  botsRoot: string = botsRootFolder()
): boolean {
  const root = foldedPath(botsRoot)
  if (!root || !paths?.length) {
    return false
  }
  const prefix = `${root}/`
  return paths.some((path) => {
    const folded = foldedPath(path)
    return folded.startsWith(prefix)
  })
}
