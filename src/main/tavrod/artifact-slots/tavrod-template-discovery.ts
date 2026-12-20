import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { TAVROD_TEMPLATE_MANIFEST_FILENAME } from '../../../shared/remote-runtime/tavrod-distribution/tavrod-artifacts'
import { TavrodArtifactsUnavailableError } from '../diagnostics/tavrod-host-unavailable'
export function getTavrodTemplateCandidates(): string[] {
  const candidates: string[] = []
  if (process.env.TAVRO_TAVROD_TEMPLATE_PATH) {
    candidates.push(process.env.TAVRO_TAVROD_TEMPLATE_PATH)
  }
  if (process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'tavrod-template'))
  }
  const appPath = getAppEnvironment().getAppPath()
  candidates.push(
    join(appPath, 'out', 'tavrod-template'),
    join(appPath, 'resources', 'tavrod-template')
  )
  return [...new Set(candidates)]
}
async function findTemplateDir(): Promise<string | undefined> {
  for (const candidate of getTavrodTemplateCandidates()) {
    try {
      const manifest = await lstat(join(candidate, TAVROD_TEMPLATE_MANIFEST_FILENAME))
      if (manifest.isFile() && manifest.size > 0) {
        return candidate
      }
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
  }
  return undefined
}

export async function resolveTavrodTemplateDir(): Promise<string> {
  const found = await findTemplateDir()
  if (!found) {
    throw new TavrodArtifactsUnavailableError('The packaged tavrod deployment template is missing')
  }
  return found
}
