import { syncSystemCodexResourcesIntoManagedHome } from '../../configuration/homes/codex-managed-home-resources'
import { hasCustomCodexHomeOverrideForLaunch } from '../../configuration/homes/codex-real-home-path'
import { prepareIsolatedHome } from '../../configuration/homes/codex-isolated-home-sync'
import { parentPort, workerData } from 'node:worker_threads'
import {
  runCodexHookPassRequest,
  toTransportedError
} from '../../hooks/installation/codex-hook-pass-worker'
import { installWorkerSendLedger } from '../../../worker-threads/worker-send-ledger'
import {
  grantCodexProjectTrust,
  listCodexProjectTrustOwnedConfigs,
  removeTavroCreatedProjectTrust
} from './codex-project-trust-transaction'
import { removeTavroCreatedAntigravityTrust } from '../../../agent-launch/trust/antigravity-workspace-trust-removal'
import type {
  CodexProjectTrustWorkerRequest,
  CodexProjectTrustWorkerResponse
} from './codex-project-trust-worker-protocol'

export function handleCodexProjectTrustRequest(
  request: CodexProjectTrustWorkerRequest
): CodexProjectTrustWorkerResponse | Promise<CodexProjectTrustWorkerResponse> {
  try {
    switch (request.kind) {
      case 'syncResources':
        syncSystemCodexResourcesIntoManagedHome(request.targetHome, request.sourceHome)
        return { id: request.id, ok: true }
      case 'checkLaunchHome':
        return {
          id: request.id,
          ok: true,
          customHome: hasCustomCodexHomeOverrideForLaunch(request.env)
        }
      case 'prepareIsolatedHome':
        prepareIsolatedHome(request.targetHome, request.sourceHome)
        return { id: request.id, ok: true }
      case 'hookPass':
        return runCodexHookPassRequest(request).then(
          (hookPass) => ({ id: request.id, ok: true, hookPass }),
          (error: unknown) => ({ id: request.id, ok: false, error: toTransportedError(error) })
        )
      case 'grant':
        grantCodexProjectTrust(request.configFiles, request.workspacePath, request.ledgerPath)
        return { id: request.id, ok: true }
      case 'listOwnedConfigs':
        return {
          id: request.id,
          ok: true,
          configFiles: listCodexProjectTrustOwnedConfigs(request.projectPath, request.ledgerPath)
        }
      case 'removeOwned':
        removeTavroCreatedProjectTrust(request.configPath, request.projectPath, request.ledgerPath)
        return { id: request.id, ok: true }
      case 'removeAntigravityOwned':
        removeTavroCreatedAntigravityTrust(request.ledgerPath, request.workspacePath)
        return { id: request.id, ok: true }
    }
  } catch (error) {
    return { id: request.id, ok: false, error: toTransportedError(error) }
  }
}

// Imported without a parent port only by its test fixture.
const port = parentPort
if (port) {
  installWorkerSendLedger('tavro-codex-project-trust')
  adoptMainResourcesPath()
  port.on('message', async (request: CodexProjectTrustWorkerRequest) => {
    port.postMessage(await handleCodexProjectTrustRequest(request))
  })
}

/** Windows hook commands name a bundled binary under resources; it must match main's spelling. */
function adoptMainResourcesPath(): void {
  const data: unknown = workerData
  const resourcesPath =
    data && typeof data === 'object' && 'resourcesPath' in data ? data.resourcesPath : undefined
  if (typeof resourcesPath === 'string' && !('resourcesPath' in process)) {
    Object.defineProperty(process, 'resourcesPath', { value: resourcesPath })
  }
}
