import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { join } from 'node:path'
import type { ClaudeRateLimitAccountsState } from '../../shared/agent-accounts/managed-account-types'
import { projectSubscriptionProvidersViaRust } from '../rate-limits/rust-account-projection-client'
import { attachSessionEffectiveRoute } from './cc-switch-effective-route'
import { subscriptionHomeForAccount } from './cc-switch-subscription-home'
import { agentModelCatalogStore } from '../native-chat/agent-model-catalog/agent-model-catalog-store'
import { agentModelCatalogFingerprint } from '../native-chat/agent-model-catalog/agent-model-catalog-fingerprint'
import { subscriptionAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import { bundledOfficialModelCatalogs } from '../../shared/cc-switch/cc-switch-official-catalog-snapshot'
import { isAgentSessionId } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  isCcSwitchApp,
  isCcSwitchEffort,
  isCcSwitchRoute,
  isCcSwitchModelCatalogRequest,
  isCcSwitchModelId
} from '../../shared/cc-switch/cc-switch-types'
import { isTrustedUIRenderer } from '../ipc/ui'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  listCcSwitchProvidersOffMain,
  resolveCcSwitchCliRouteSelectionOffMain
} from './cc-switch-route-worker-client'
import { sameCcSwitchRouteSource, sessionCcSwitchSelection } from './cc-switch-session-policy'
import { readCcSwitchNativeAccount, type CcSwitchAccountReaders } from './cc-switch-native-account'
import { readCodexConfiguredEffort } from './cc-switch-codex-config'
import { agentSessionAccountHomePath } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { changeCcSwitchSessionRoute } from './cc-switch-session-selection'
import { createCcSwitchModelCatalog } from './cc-switch-model-catalog'
import { createCcSwitchOfficialPublicCatalog } from './cc-switch-official-catalog-cache'
import { createOfficialCatalogFileStore } from './cc-switch-official-catalog-file'
import type { TavroRuntimeService } from '../runtime/tavro-runtime'
import { canSwitchDraftRecord, switchDraftChat, isDraftChatChoice } from './switch-draft-chat'

function assertMainFrame(event: IpcMainInvokeEvent): void {
  if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('CC Switch is available from the main Tavro window.')
  }
}

function localStore(sessionId: unknown) {
  if (!isAgentSessionId(sessionId)) {
    throw new Error('Invalid chat identifier.')
  }
  const host = getStructuredAgentSessionHost()
  const store = host?.deps.store
  const record = store?.getRecord(sessionId)
  if (!host || !store || !record) {
    throw new Error('This chat is unavailable on the local Tavro host.')
  }
  return { host, store, record }
}

export function registerCcSwitchHandlers(
  settings: { getSettings: () => GlobalSettings },
  accountService: { listAccounts: CcSwitchAccountReaders['readCodexAccounts'] },
  claudeAccounts: { listAccounts: () => ClaudeRateLimitAccountsState },
  runtime: TavroRuntimeService
): void {
  const modelCatalog = createCcSwitchModelCatalog(
    join(app.getPath('userData'), 'provider-model-catalogs')
  )
  const officialCatalog = createCcSwitchOfficialPublicCatalog({
    initialCatalog: (brand) => bundledOfficialModelCatalogs[brand],
    persistence: createOfficialCatalogFileStore(
      join(app.getPath('userData'), 'official-model-catalogs')
    )
  })
  const accounts: CcSwitchAccountReaders = {
    getSettings: () => settings.getSettings(),
    readCodexAccounts: () => accountService.listAccounts()
  }
  ipcMain.handle('ccSwitch:accounts', async (event, app: unknown) => {
    assertMainFrame(event)
    if (!isCcSwitchApp(app)) {
      throw new Error('Unknown subscription client.')
    }
    if (app === 'antigravity' || app === 'dsh') {
      return []
    }
    const state =
      app === 'codex' ? await accountService.listAccounts() : claudeAccounts.listAccounts()
    const systemDefaultEmail =
      'systemDefault' in state
        ? (state.systemDefault?.email ?? null)
        : 'systemDefaultEmail' in state
          ? (state.systemDefaultEmail ?? null)
          : null
    const providers = await projectSubscriptionProvidersViaRust({
      app,
      activeAccountId: state.activeAccountId,
      systemDefaultEmail,
      accounts: state.accounts.map((account) => ({
        id: account.id,
        email: account.email,
        displayName: account.displayName ?? null,
        managedRuntime:
          'managedHomeRuntime' in account
            ? (account.managedHomeRuntime ?? null)
            : 'managedAuthRuntime' in account
              ? (account.managedAuthRuntime ?? null)
              : null
      }))
    })
    const config = settings.getSettings()
    return Promise.all(
      providers.map(async (provider) => {
        const id = subscriptionAccountId(provider.id)
        if (!id) {
          return provider
        }
        try {
          const accountHome = await subscriptionHomeForAccount(app, id, config)
          const entry = agentModelCatalogStore.observation(
            agentModelCatalogFingerprint({
              agent: app,
              accountHome,
              wslDistro: null
            })
          )
          if (!entry || entry.unverified) {
            return provider
          }
          const latest = [entry.live, entry.discovered]
            .filter((row) => row !== null)
            .sort((a, b) => b.at - a.at)[0]
          if (!latest) {
            return provider
          }
          return {
            ...provider,
            models: latest.models.map((model) => ({
              id: model.id,
              label: model.label,
              reasoningLevels: model.efforts.map((level) => level.value)
            }))
          }
        } catch (cause) {
          return {
            ...provider,
            unavailableReason: cause instanceof Error ? cause.message : String(cause)
          }
        }
      })
    )
  })
  ipcMain.handle('ccSwitch:list', (event, app: unknown) => {
    assertMainFrame(event)
    if (!isCcSwitchApp(app)) {
      throw new Error('Unknown CC Switch client.')
    }
    return modelCatalog.withSnapshots(listCcSwitchProvidersOffMain(app))
  })
  ipcMain.handle('ccSwitch:models', (event, input: unknown) => {
    assertMainFrame(event)
    if (!isCcSwitchModelCatalogRequest(input)) {
      throw new Error('Invalid model catalog source.')
    }
    return modelCatalog.models(input)
  })
  ipcMain.handle('ccSwitch:officialModels', (event, input: unknown) => {
    assertMainFrame(event)
    if (
      !input ||
      typeof input !== 'object' ||
      !('app' in input) ||
      !isCcSwitchApp(input.app) ||
      ('brand' in input &&
        (typeof input.brand !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(input.brand))) ||
      ('refresh' in input && typeof input.refresh !== 'boolean') ||
      ('cachedOnly' in input && typeof input.cachedOnly !== 'boolean') ||
      Object.keys(input).some((key) => !['app', 'brand', 'refresh', 'cachedOnly'].includes(key))
    ) {
      throw new Error('Invalid official model catalog request.')
    }
    return officialCatalog({
      app: input.app,
      ...('brand' in input && typeof input.brand === 'string' ? { brand: input.brand } : {}),
      refresh: 'refresh' in input && input.refresh === true,
      cachedOnly: 'cachedOnly' in input && input.cachedOnly === true
    })
  })
  ipcMain.handle('ccSwitch:switchDraft', async (event, raw: unknown) => {
    assertMainFrame(event)
    if (!isDraftChatChoice(raw) || settings.getSettings().disabledTuiAgents?.includes(raw.agent)) {
      throw new Error('Invalid chat tool selection.')
    }
    return switchDraftChat(localStore(raw.sessionId).host, runtime, raw)
  })
  ipcMain.handle('ccSwitch:selection', async (event, sessionId: unknown) => {
    assertMainFrame(event)
    const routeDeps = { accountService, claudeAccounts, settings: settings.getSettings() }
    const { host, store, record } = localStore(sessionId)
    if (store.readOnly) {
      return attachSessionEffectiveRoute(
        record,
        {
          route: record.ccSwitch?.route ?? null,
          canChange: false,
          canChangeOptions: false,
          reason: 'This chat store is read-only.'
        },
        routeDeps
      )
    }
    const available = sessionCcSwitchSelection(record, false)
    if (!available.canChange) {
      return attachSessionEffectiveRoute(record, available, routeDeps)
    }
    const session = await host.conversation(record.sessionId)
    return host.serialize(record.sessionId, async () => {
      const current = store.requireWritableRecord(record.sessionId)
      const canChange = await host.launchChanges().canChange(record.sessionId)
      const selection = {
        ...sessionCcSwitchSelection(current, !canChange),
        canSwitchDraft: canSwitchDraftRecord(host, current, session)
      }
      if (current.provider !== 'codex') {
        return attachSessionEffectiveRoute(current, selection, routeDeps)
      }
      const liveHome = session.child?.accountHome
      if (current.ccSwitch && current.ccSwitch.source !== 'official') {
        const defaultEffort = readCodexConfiguredEffort(
          agentSessionAccountHomePath(liveHome ?? current.accountHome)
        )
        return attachSessionEffectiveRoute(
          current,
          defaultEffort ? { ...selection, defaultEffort } : selection,
          routeDeps
        )
      }
      const home = agentSessionAccountHomePath(
        liveHome ?? (await host.deps.launchAccountHome?.(current)) ?? current.accountHome
      )
      const defaultEffort = readCodexConfiguredEffort(home)
      const nativeAccount = home
        ? await readCcSwitchNativeAccount(home, liveHome ? 'running' : 'next-turn', accounts)
        : undefined
      const enriched = {
        ...selection,
        ...(defaultEffort ? { defaultEffort } : {}),
        ...(nativeAccount ? { nativeAccount } : {})
      }
      return attachSessionEffectiveRoute(current, enriched, routeDeps)
    })
  })
  ipcMain.handle('ccSwitch:select', async (event, raw: unknown) => {
    assertMainFrame(event)
    if (
      !raw ||
      typeof raw !== 'object' ||
      !('sessionId' in raw && 'route' in raw) ||
      (raw.route !== null && !isCcSwitchRoute(raw.route)) ||
      ('modelPicked' in raw &&
        (raw.modelPicked !== true ||
          (!raw.route && !('nativeModel' in raw && isCcSwitchModelId(raw.nativeModel))))) ||
      ('nativeModel' in raw &&
        raw.nativeModel !== undefined &&
        (raw.route !== null || !isCcSwitchModelId(raw.nativeModel))) ||
      ('nativeEffort' in raw &&
        raw.nativeEffort !== undefined &&
        (raw.route !== null ||
          (!isCcSwitchEffort(raw.nativeEffort) &&
            !(raw.nativeEffort === 'default' && 'modelPicked' in raw && raw.modelPicked === true))))
    ) {
      throw new Error('Invalid CC Switch route.')
    }
    const { host, store, record } = localStore(raw.sessionId)
    if (store.readOnly) {
      throw new Error('This chat store is read-only.')
    }
    const availability = sessionCcSwitchSelection(record, false)
    if (!availability.canChange) {
      throw new Error(availability.reason)
    }
    if (raw.route && raw.route.app !== record.provider) {
      throw new Error('The selected CC Switch provider belongs to another CLI.')
    }
    const selected = raw.route && (await resolveCcSwitchCliRouteSelectionOffMain(raw.route))
    const binding = selected?.binding ?? null
    if (binding?.source === 'official' && !sameCcSwitchRouteSource(record.ccSwitch, binding)) {
      await host.deps.launchAccountHome?.({ ...record, ccSwitch: binding })
    }
    const input = raw as { nativeModel?: string; nativeEffort?: string; modelPicked?: true }
    const nativeModel = typeof input.nativeModel === 'string' ? input.nativeModel : undefined
    const nativeEffort = typeof input.nativeEffort === 'string' ? input.nativeEffort : undefined
    return changeCcSwitchSessionRoute(
      host,
      record.sessionId,
      binding,
      nativeModel,
      input.modelPicked === true ? true : undefined,
      selected?.name,
      nativeEffort
    )
  })
}
