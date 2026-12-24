import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { botsRootFolder } from '../../bots/bot-home'

/** Real path when it exists; otherwise the nearest existing parent, so `..` and symlinks cannot stay under the bots root by spelling alone. */
function canonicalPath(input: string): string | null {
  if (!isAbsolute(input)) {
    return null
  }
  let current = resolve(input)
  const suffix: string[] = []
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      const real = realpathSync(current)
      return suffix.reduceRight((path, name) => join(path, name), real)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        break
      }
      const parent = dirname(current)
      if (parent === current) {
        break
      }
      suffix.push(basename(current))
      current = parent
    }
  }
  return resolve(input)
}

function isStrictChild(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel.length > 0 && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** A coordinator chat lives in a bot home under `~/.tavro/bots/<name>` (or the profile's bots root).
 *  Project workspaces, including ones a bot later dispatches, stay outside that root. */
export function isBotCoordinatorWorkspace(
  paths: readonly string[] | undefined,
  botsRoot: string = botsRootFolder()
): boolean {
  const root = canonicalPath(botsRoot)
  if (!root || !paths?.length) {
    return false
  }
  return paths.every((path) => {
    const target = canonicalPath(path)
    return target !== null && isStrictChild(root, target)
  })
}
