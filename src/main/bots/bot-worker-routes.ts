import { antigravityAccountIdForHome } from '../antigravity/antigravity-account-home'
import type { Bot } from '../../shared/bot-types'
import type { BotWorkerMention } from '../../shared/bots/bot-worker-mention'
import {
  isCcSwitchApp,
  isCcSwitchEffort,
  isCcSwitchModelId,
  type CcSwitchApp,
  type CcSwitchProvider
} from '../../shared/cc-switch/cc-switch-types'
import {
  subscriptionAccountId,
  antigravityGatewayAccountId
} from '../../shared/cc-switch/cc-switch-subscriptions'
import { agentSessionAccountHomePath } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { accountSource, type RouteSettings } from '../cc-switch/cc-switch-native-account'
import { readNativeCliRoute } from '../cc-switch/native-cli-route'
import { readCodexConfiguredEffort } from '../cc-switch/cc-switch-codex-config'
import { listCcSwitchProvidersOffMain } from '../cc-switch/cc-switch-route-worker-client'
import { getAntigravityAccountService } from '../antigravity/native-account-host'
import {
  createLineageRunningSessionResolver,
  readAgentSessionRecordStore
} from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { BotChatTreeIndex } from './bot-chat-tree-index'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'

/** Refresh from the session, even for settled dispatches whose tree row is cached. */
export async function readBotWorkerRoutes(
  index: BotChatTreeIndex | null,
  bot: Bot,
  settings: RouteSettings,
  ids?: readonly string[]
): Promise<BotWorkerMention[]> {
  if (!index) {
    throw new Error('Worker history is unavailable.')
  }
  const resolve = createLineageRunningSessionResolver(readAgentSessionRecordStore())
  const workers = index.base(bot).placement.directWorkers(ids ? new Set(ids) : undefined)
  const seen = new Set<string>()
  const catalogs = new Map<CcSwitchApp, Promise<CcSwitchProvider[]>>()
  const catalog = (app: CcSwitchApp) => {
    const read =
      catalogs.get(app) ??
      listCcSwitchProvidersOffMain(app).catch((error: unknown) => {
        console.warn(
          '[bots] CC Switch catalog unavailable, only native accounts and CLI settings can be resolved.',
          error
        )
        return []
      })
    catalogs.set(app, read)
    return read
  }
  const agyAccounts = async () => {
    try {
      return await (await getAntigravityAccountService({ runtime: 'host' })).listAccounts()
    } catch (error) {
      console.warn('[bots] Antigravity accounts unavailable for worker routes.', error)
      return null
    }
  }
  let agy: ReturnType<typeof agyAccounts> | undefined
  const result: BotWorkerMention[] = []
  for (const { sessionId, dispatch } of workers) {
    try {
      const running = resolve(sessionId)
      if (
        running.kind !== 'here' ||
        running.record.neverStarted ||
        !isNativeLocalLocation(running.record.location) ||
        (!ids && seen.has(running.sessionId))
      ) {
        continue
      }
      const { record } = running
      const agent = record.provider
      if (!isCcSwitchApp(agent) || agent === 'dsh') {
        continue
      }
      seen.add(running.sessionId)
      const route = record.ccSwitch?.route
      const home = agentSessionAccountHomePath(
        record.launchedAccount?.accountHome ?? record.accountHome
      )
      const providers =
        route?.providerId.startsWith('ccs-') || (!route && agent !== 'antigravity')
          ? await catalog(agent)
          : []
      const native = await readNativeCliRoute(
        record,
        providers,
        settings.agentDefaultEnv?.[agent],
        home
      )
      const model = route?.model ?? native?.modelId ?? record.options?.model
      if (!isCcSwitchModelId(model)) {
        continue
      }
      const effort = route
        ? route.effort
        : (native?.effort ??
          record.options?.effort ??
          (agent === 'codex' ? readCodexConfiguredEffort(home) : undefined))
      let providerId = route?.providerId ?? native?.providerId
      let providerLabel =
        native?.providerLabel ?? providers.find((entry) => entry.id === providerId)?.name
      if (
        !native &&
        (!providerId || subscriptionAccountId(providerId)) &&
        agent !== 'antigravity'
      ) {
        const source = accountSource(agent, home, settings, providerId)
        providerId = source.providerId
        providerLabel = source.providerLabel
      } else if (
        (agent === 'antigravity' && !providerId) ||
        (providerId && antigravityGatewayAccountId(providerId))
      ) {
        agy ??= agyAccounts()
        const state = await agy
        if (state) {
          const id = providerId
            ? antigravityGatewayAccountId(providerId)
            : (antigravityAccountIdForHome(record.launchedAccount?.accountHome ?? null) ??
              state.selectedAccountId ??
              state.activeAccountId ??
              (state.currentAccount ? 'current' : undefined))
          providerId ??= id ? `antigravity-account:${id}` : undefined
          const account =
            id === 'current'
              ? state.currentAccount
              : state.accounts.find((entry) => entry.id === id)
          providerLabel = account?.email ?? account?.subject ?? undefined
        }
      }
      if ((!providerId && !native) || (providerId?.startsWith('ccs-') && !providerLabel)) {
        continue
      }
      result.push({
        dispatchId: dispatch.id,
        sessionId: running.sessionId,
        title: dispatch.title ?? '',
        agent,
        providerId,
        providerLabel,
        model,
        ...(isCcSwitchEffort(effort) ? { effort } : {})
      })
    } catch (error) {
      console.warn('[bots] Skipping a worker route that could not be resolved.', error)
    }
  }
  return result
}
