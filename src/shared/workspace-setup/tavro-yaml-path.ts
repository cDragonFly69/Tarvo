import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../errors/definitive-filesystem-absence'

export const TAVRO_YAML_FILENAME = 'tavro.yaml'
export const LEGACY_TAVRO_YAML_FILENAME = 'orca.yaml'

/** Resolves current project setup input and refuses divergent current/legacy copies. */
export async function getTavroYamlPath(repoPath: string): Promise<string | null> {
  const currentPath = join(repoPath, TAVRO_YAML_FILENAME)
  const legacyPath = join(repoPath, LEGACY_TAVRO_YAML_FILENAME)
  const [hasCurrent, hasLegacy] = await Promise.all([
    setupFileExists(currentPath),
    setupFileExists(legacyPath)
  ])

  if (hasCurrent && hasLegacy) {
    const [current, legacy] = await Promise.all([readFile(currentPath), readFile(legacyPath)])
    if (!current.equals(legacy)) {
      throw new Error(
        `Both ${currentPath} and legacy ${legacyPath} exist with different contents. Keep one project setup file.`
      )
    }
  }
  if (hasCurrent) {
    return currentPath
  }
  return hasLegacy ? legacyPath : null
}

async function setupFileExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}
