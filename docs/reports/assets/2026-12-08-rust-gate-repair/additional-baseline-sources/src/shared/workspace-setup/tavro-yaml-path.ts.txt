import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const TAVRO_YAML_FILENAME = 'tavro.yaml'
export const LEGACY_TAVRO_YAML_FILENAME = 'orca.yaml'

/** Resolves current project setup input and refuses divergent current/legacy copies. */
export function getTavroYamlPath(repoPath: string): string | null {
  const currentPath = join(repoPath, TAVRO_YAML_FILENAME)
  const legacyPath = join(repoPath, LEGACY_TAVRO_YAML_FILENAME)
  const hasCurrent = existsSync(currentPath)
  const hasLegacy = existsSync(legacyPath)

  if (hasCurrent && hasLegacy) {
    const current = readFileSync(currentPath)
    const legacy = readFileSync(legacyPath)
    if (!current.equals(legacy)) {
      throw new Error(
        `Both ${currentPath} and legacy ${legacyPath} exist with different contents. Keep one project setup file.`
      )
    }
  }
  if (hasCurrent) return currentPath
  return hasLegacy ? legacyPath : null
}
