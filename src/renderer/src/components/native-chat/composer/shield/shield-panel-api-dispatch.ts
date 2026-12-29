import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import type {
  ShieldVmRuntimeStatus,
  ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'
import {
  adaptShieldHealthIntoSnapshot,
  adaptShieldSnapshot,
  isSharedShieldApi,
  toSharedProxyNode,
  toSharedSettingsPatch,
  type AnyWindowShieldApi
} from './shield-panel-backend-adapter'
import type {
  ManagedNetworkFallbackApi,
  ShieldEngineId,
  ShieldNodeInput,
  ShieldSettings,
  ShieldSnapshot
} from './shield-panel-types'

type WindowWithShieldApi = Window & {
  api?: {
    shield?: AnyWindowShieldApi
    settings?: { managedNetwork?: ManagedNetworkFallbackApi }
  }
}

export const readShieldApi = (): AnyWindowShieldApi | undefined =>
  typeof window === 'undefined' ? undefined : (window as WindowWithShieldApi).api?.shield

export const readManagedNetworkApi = (): ManagedNetworkFallbackApi | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as WindowWithShieldApi).api?.settings?.managedNetwork

export async function fetchShieldSnapshotViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId
): Promise<ShieldSnapshot> {
  const raw = isSharedShieldApi(api)
    ? await api.getShieldSnapshot({ agent: engine })
    : await api.getShieldSnapshot({ engine })
  return adaptShieldSnapshot(engine, raw)
}

export async function probeShieldHealthViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  prev: ShieldSnapshot
): Promise<ShieldSnapshot> {
  if (isSharedShieldApi(api)) {
    return adaptShieldHealthIntoSnapshot(
      prev,
      await api.probeShieldHealth({ agent: engine, forceRefresh: true })
    )
  }
  return adaptShieldSnapshot(engine, await api.probeShieldHealth({ engine, forceRefresh: true }))
}

export async function updateShieldSettingsViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  patch: Partial<ShieldSettings>
): Promise<ShieldSnapshot> {
  const raw = isSharedShieldApi(api)
    ? await api.updateShieldSettings(toSharedSettingsPatch(patch))
    : await api.updateShieldSettings({ ...patch, engine })
  return adaptShieldSnapshot(engine, raw)
}

export async function upsertShieldNodeViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  node: ShieldNodeInput
): Promise<ShieldSnapshot> {
  const raw = isSharedShieldApi(api)
    ? await api.upsertShieldNode(toSharedProxyNode(node))
    : await api.upsertShieldNode(node)
  return adaptShieldSnapshot(engine, raw)
}

export async function deleteShieldNodeViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  nodeId: string
): Promise<ShieldSnapshot> {
  return adaptShieldSnapshot(engine, await api.deleteShieldNode(nodeId))
}

export async function bindShieldAccountViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  accountId: string,
  proxyNodeId: string | null,
  prev: ShieldSnapshot
): Promise<ShieldSnapshot> {
  if (isSharedShieldApi(api)) {
    if (!proxyNodeId) {
      return prev
    }
    return adaptShieldSnapshot(
      engine,
      await api.bindShieldAccount({ agent: engine, accountKey: accountId, nodeId: proxyNodeId })
    )
  }
  return adaptShieldSnapshot(
    engine,
    await api.bindShieldAccount({ engine, accountId, proxyNodeId })
  )
}

export async function clearTrustedExitViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  accountId: string,
  prev: ShieldSnapshot
): Promise<ShieldSnapshot> {
  if (isSharedShieldApi(api)) {
    await api.clearShieldTrustedExit({ agent: engine, accountKey: accountId })
    return adaptShieldHealthIntoSnapshot(
      prev,
      await api.probeShieldHealth({ agent: engine, forceRefresh: true })
    )
  }
  await api.clearShieldTrustedExit({ engine, accountId })
  return adaptShieldSnapshot(engine, await api.probeShieldHealth({ engine, forceRefresh: true }))
}

export async function exportShieldReportViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId
): Promise<string> {
  return isSharedShieldApi(api)
    ? (await api.exportRedactedShieldReport()).markdown
    : await api.exportRedactedShieldReport({ engine })
}

export async function autoConfigureShieldProxyViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  accountId: string,
  prev: ShieldSnapshot
): Promise<{ ok: boolean; snapshot: ShieldSnapshot; message: string }> {
  if (isSharedShieldApi(api)) {
    const result = await api.autoConfigureShieldProxy({ agent: engine, accountKey: accountId })
    return {
      ok: result.ok,
      snapshot: adaptShieldSnapshot(engine, result.snapshot),
      message: result.message
    }
  }
  if (typeof api.autoConfigureShieldProxy === 'function') {
    const result = await api.autoConfigureShieldProxy({ engine, accountId })
    return {
      ok: result.ok,
      snapshot: adaptShieldSnapshot(engine, result.snapshot),
      message: result.message ?? ''
    }
  }
  return { ok: false, snapshot: prev, message: '' }
}

export async function updateSettingsAndMaybeAutoDetectViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  patch: Partial<ShieldSettings>,
  shouldAutoDetect: boolean
): Promise<{ snapshot: ShieldSnapshot; notice: string | null }> {
  const updated = await updateShieldSettingsViaApi(api, engine, patch)
  if (
    !shouldAutoDetect ||
    (!isSharedShieldApi(api) && typeof api.autoConfigureShieldProxy !== 'function')
  ) {
    return { snapshot: updated, notice: null }
  }
  const result = await autoConfigureShieldProxyViaApi(api, engine, updated.account.id, updated)
  return {
    snapshot: result.snapshot,
    notice: !result.ok && result.message ? result.message : null
  }
}

export async function launchShieldVmAppViaApi(
  api: AnyWindowShieldApi,
  prev: ShieldSnapshot
): Promise<{
  ok: boolean
  vmRuntime: ShieldSnapshot['vmRuntime']
  message: string
}> {
  if (isSharedShieldApi(api)) {
    const result = await api.launchShieldVmApp()
    return {
      ok: result.ok,
      vmRuntime: result.vmRuntime,
      message: result.message
    }
  }
  if (typeof api.launchShieldVmApp === 'function') {
    const result = await api.launchShieldVmApp()
    return {
      ok: result.ok,
      vmRuntime: result.vmRuntime ?? prev.vmRuntime ?? null,
      message: result.message ?? ''
    }
  }
  return { ok: false, vmRuntime: prev.vmRuntime ?? null, message: '' }
}

export function openShieldVmDownloadPage(): void {
  openAppHttpLink('https://orbstack.dev/download')
}

export async function openShieldVmInstallPageViaApi(api: AnyWindowShieldApi): Promise<void> {
  if ('openShieldVmInstallPage' in api && typeof api.openShieldVmInstallPage === 'function') {
    await api.openShieldVmInstallPage()
    return
  }
  openShieldVmDownloadPage()
}

export async function probeShieldVmRuntimeViaApi(
  api: AnyWindowShieldApi
): Promise<ShieldVmRuntimeStatus | null> {
  if ('probeShieldVmRuntime' in api && typeof api.probeShieldVmRuntime === 'function') {
    const result = await api.probeShieldVmRuntime()
    if (result && typeof result === 'object' && 'state' in result) {
      return result
    }
  }
  return null
}

export async function getShieldVmSetupProgressViaApi(
  api: AnyWindowShieldApi
): Promise<ShieldVmSetupProgress | null> {
  if ('getShieldVmSetupProgress' in api && typeof api.getShieldVmSetupProgress === 'function') {
    return (await api.getShieldVmSetupProgress()) ?? null
  }
  return null
}

export async function setupShieldVmIsolationViaApi(
  api: AnyWindowShieldApi,
  engine: ShieldEngineId,
  accountId: string
): Promise<ShieldVmSetupProgress | null> {
  if ('setupShieldVmIsolation' in api && typeof api.setupShieldVmIsolation === 'function') {
    return (await api.setupShieldVmIsolation({ agent: engine, accountKey: accountId })) ?? null
  }
  return null
}
