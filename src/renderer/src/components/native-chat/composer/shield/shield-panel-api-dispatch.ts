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
