import { join } from 'node:path'
import {
  adoptFileObservation,
  captureFileObservation
} from '../../../filesystem/file-content-observation'
import { runExclusivelyForCodexTrustConfig } from '../../trust/toml/codex-trust-config-mutation-queue'
import { runCodexHookPassOnTrustWorker } from '../../trust/project-trust/codex-project-trust-worker-client'
import type { CodexHookPassRequest } from '../../hooks/installation/codex-hook-pass-worker'
import { getSystemCodexHomePath, resolveTavroManagedCodexHomePath } from '../homes/codex-home-paths'
import type { CodexSettingsPromotionHomes } from './config-settings-promotion'

function defaultHomes(): CodexSettingsPromotionHomes {
  return {
    runtimeHomePath: resolveTavroManagedCodexHomePath(),
    systemHomePath: getSystemCodexHomePath()
  }
}

async function runConfigPass(
  pass: CodexHookPassRequest,
  systemHomePath: string,
  configMirror: CodexSettingsPromotionHomes | null
): Promise<boolean> {
  // Reentrant lanes keep launch preparation's runtime-before-system ownership across awaits.
  return runExclusivelyForCodexTrustConfig(join(pass.runtimeHomePath, 'config.toml'), () =>
    runExclusivelyForCodexTrustConfig(join(systemHomePath, 'config.toml'), async () => {
      let result
      try {
        result = await runCodexHookPassOnTrustWorker({
          ...pass,
          configMirror,
          observation: captureFileObservation()
        })
      } catch (error) {
        adoptFileObservation({ matches: false, files: [] })
        throw error
      }
      adoptFileObservation(result.observation ?? { matches: false, files: [] })
      if (result.config && 'error' in result.config) {
        throw result.config.error
      }
      if (result.effectsError) {
        throw result.effectsError
      }
      if (result.effects?.kind === 'status') {
        throw new Error(result.effects.status.detail ?? 'Codex config preparation failed')
      }
      if (pass.mode === 'mirror') {
        if (!result.config) {
          throw new Error('Codex config worker returned no mirror result')
        }
        return result.config.value
      }
      if (result.effects?.kind !== 'written') {
        throw new Error('Codex config worker returned no preparation result')
      }
      return result.effects.complete
    })
  )
}

export function syncSystemConfigIntoManagedCodexHomeOffMain(
  homes: CodexSettingsPromotionHomes = defaultHomes()
): Promise<boolean> {
  return runConfigPass(
    { mode: 'mirror', runtimeHomePath: homes.runtimeHomePath },
    homes.systemHomePath,
    homes
  )
}

export async function syncSystemConfigIntoLegacySharedCodexHomeOffMain(
  homes: CodexSettingsPromotionHomes = defaultHomes()
): Promise<void> {
  await runConfigPass({ mode: 'legacyMirror', ...homes }, homes.systemHomePath, null)
}

export async function ensureCodexDaemonSocketGuardOffMain(runtimeHomePath: string): Promise<void> {
  await runConfigPass({ mode: 'daemonGuard', runtimeHomePath }, getSystemCodexHomePath(), null)
}
