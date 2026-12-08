import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync
} from 'node:fs'
import { join } from 'node:path'

function isEmptyDirectory(path: string): boolean {
  return lstatSync(path).isDirectory() && readdirSync(path).length === 0
}

function pointsTo(source: string, target: string): boolean {
  if (!existsSync(source) || !existsSync(target)) {
    return false
  }
  // Case/Unicode aliases can be the same directory without being symbolic links.
  const sourceStat = statSync(source, { bigint: true })
  const targetStat = statSync(target, { bigint: true })
  return (
    sourceStat.ino !== 0n && sourceStat.dev === targetStat.dev && sourceStat.ino === targetStat.ino
  )
}

function createLegacyPathAlias(source: string, target: string, platform: NodeJS.Platform): void {
  symlinkSync(target, source, platform === 'win32' ? 'junction' : 'dir')
}

/** Moves one legacy profile without hiding competing data and leaves old paths pointing at it. */
export function migrateLegacyUserDataDirectory(options: {
  appDataPath: string
  directoryName: string
  legacyDirectoryNames: readonly string[]
  platform: NodeJS.Platform
}): string {
  const target = join(options.appDataPath, options.directoryName)
  mkdirSync(options.appDataPath, { recursive: true })

  const legacyPaths = [...new Set(options.legacyDirectoryNames)]
    .map((directoryName) => join(options.appDataPath, directoryName))
    .filter((path) => path !== target && existsSync(path) && !pointsTo(path, target))
  for (const path of legacyPaths) {
    if (!lstatSync(path).isDirectory() || !statSync(path).isDirectory()) {
      throw new Error(
        `Cannot migrate Tavro data because the legacy path ${path} is not a directory.`
      )
    }
  }

  const dataSources = legacyPaths.filter((path) => !isEmptyDirectory(path))
  if (dataSources.length > 1) {
    throw new Error(
      `Cannot migrate Tavro data because multiple legacy directories contain data: ${dataSources.join(', ')}. No files were moved.`
    )
  }

  const hasTarget = existsSync(target)
  if (hasTarget && !isEmptyDirectory(target) && dataSources.length > 0) {
    throw new Error(
      `Cannot migrate Tavro data because both ${target} and legacy data at ${dataSources[0]} exist. No files were moved.`
    )
  }

  const source = dataSources[0] ?? legacyPaths[0]
  if (hasTarget && isEmptyDirectory(target) && source) {
    rmdirSync(target)
  }
  if (!source) {
    return target
  }

  const removedEmptyPaths: string[] = []
  const sourceIsEmpty = isEmptyDirectory(source)
  const sourceWasMoved = !sourceIsEmpty || !existsSync(target)
  if (sourceWasMoved) {
    renameSync(source, target)
  } else {
    rmdirSync(source)
    removedEmptyPaths.push(source)
  }

  const aliasedPaths: string[] = []
  try {
    for (const legacyPath of legacyPaths) {
      if (legacyPath === source) {
        createLegacyPathAlias(legacyPath, target, options.platform)
        aliasedPaths.push(legacyPath)
        continue
      }
      if (isEmptyDirectory(legacyPath)) {
        rmdirSync(legacyPath)
        removedEmptyPaths.push(legacyPath)
      }
      createLegacyPathAlias(legacyPath, target, options.platform)
      aliasedPaths.push(legacyPath)
    }
    for (const legacyPath of aliasedPaths) {
      if (!pointsTo(legacyPath, target)) {
        throw new Error(`The legacy data alias at ${legacyPath} does not resolve to ${target}.`)
      }
    }
  } catch (error) {
    for (const alias of aliasedPaths) {
      if (existsSync(alias) && lstatSync(alias).isSymbolicLink()) {
        unlinkSync(alias)
      }
    }
    for (const emptyPath of removedEmptyPaths) {
      mkdirSync(emptyPath, { recursive: true })
    }
    if (sourceWasMoved) {
      try {
        renameSync(target, source)
      } catch (rollbackError) {
        throw new Error(
          `Tavro data was moved to ${target}, but compatibility setup failed and rollback failed: ${String(rollbackError)}`,
          { cause: error }
        )
      }
    }
    throw new Error(`Could not preserve the legacy data paths beside ${target}.`, { cause: error })
  }
  return target
}
