import { useCallback, useEffect, useRef, useState } from 'react'
import {
  publishCcSwitchSelection,
  useCcSwitchProviders,
  useResolvedCcSwitchProviders
} from '@/hooks/use-cc-switch-providers'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { launchStateLifecycle } from '@/lib/agent-session/launch/structured-agent-session-launch-lifecycle'
import {
  getStructuredLaunchStateBySessionId,
  subscribeStructuredAgentLaunchStatus
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import {
  clearPendingProviderAccountSwitch,
  pendingProviderAccountRoute,
  pendingProviderAccountSelection,
  publishProviderAccountSync,
  reconcilePendingProviderAccountSwitch,
  subscribeProviderAccountSync
} from '@/lib/provider-accounts/provider-account-sync'
import {
  isCcSwitchApp,
  type CcSwitchRoute,
  type CcSwitchSelection
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'
import {
  ccSwitchErrorMessage,
  recordSelectedNativeChatModel,
  startNativeChatModelRoute
} from './native-chat-cc-switch-start-chat'

export function useNativeChatCcSwitch(
  sessionId: string | undefined,
  agent: string | undefined,
  isBlankDraft?: boolean
) {
  const app = sessionId && isCcSwitchApp(agent) ? agent : undefined
  const currentClientApp: ModelRouteClientApp | undefined =
    app ?? (sessionId && (agent === 'dsh' || agent === 'grok') ? agent : undefined)
  const api = sessionId && app ? window.api?.ccSwitch : undefined
  const catalog = useCcSwitchProviders(app)
  const [selection, setSelection] = useState<CcSwitchSelection | null>(null)
  const [selectionError, setSelectionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const current = useRef(sessionId)
  const writing = useRef(false)
  const revision = useRef(0)
  const refreshCurrent = useRef<() => void>(() => {})
  const providers = useResolvedCcSwitchProviders(
    app,
    Boolean(api),
    catalog,
    selection?.route?.providerId
  )
  const hasProvider = useLatestHandler((id: string) => providers.some((row) => row.id === id))
  const refreshCatalog = catalog.refresh
  const refresh = useCallback(() => {
    refreshCurrent.current()
    refreshCatalog()
  }, [refreshCatalog])

  useEffect(() => {
    let disposed = false
    current.current = sessionId
    setSelection(null)
    setSelectionError(null)
    if (!api || !app || !sessionId) {
      return
    }
    const read = (refreshMissingProvider = true): void => {
      if (writing.current) {
        return
      }
      const launchState = getStructuredLaunchStateBySessionId(sessionId)
      const lifecycle = launchState ? launchStateLifecycle(launchState) : null
      if (lifecycle === 'pending') {
        const pendingRoute = launchState?.intent.params.ccSwitchRoute ?? null
        setSelection((prev) => {
          const route = pendingProviderAccountRoute(sessionId, pendingRoute)
          if (
            prev &&
            prev.route?.app === route?.app &&
            prev.route?.providerId === route?.providerId &&
            prev.route?.model === route?.model &&
            prev.route?.effort === route?.effort
          ) {
            return prev
          }
          return {
            route,
            ...(route ? { modelPicked: true as const } : {}),
            canChange: false,
            canChangeOptions: false
          }
        })
        setSelectionError(null)
        return
      }
      if (
        lifecycle === 'failed' ||
        lifecycle === 'visibility-unknown' ||
        lifecycle === 'cancelled'
      ) {
        setSelectionError(null)
        return
      }
      const requestedRevision = ++revision.current
      void api
        .selection(sessionId)
        .then(async (next) => {
          let resolved = next
          if (!writing.current) {
            const reconciled = await reconcilePendingProviderAccountSwitch(sessionId, next, api)
            if (reconciled) {
              resolved = reconciled
            }
          }
          if (!disposed && requestedRevision === revision.current) {
            setSelection(pendingProviderAccountSelection(sessionId, resolved))
            publishCcSwitchSelection(sessionId, resolved)
            setSelectionError(null)
            const providerId = resolved.route?.providerId
            if (
              refreshMissingProvider &&
              providerId &&
              !providerId.startsWith('antigravity-account:') &&
              !hasProvider(providerId)
            ) {
              refreshCatalog()
            }
          }
        })
        .catch((cause: unknown) => {
          if (!disposed && requestedRevision === revision.current) {
            const currentLaunch = getStructuredLaunchStateBySessionId(sessionId)
            const currentLifecycle = currentLaunch ? launchStateLifecycle(currentLaunch) : null
            if (currentLifecycle && currentLifecycle !== 'published') {
              setSelectionError(null)
              return
            }
            setSelectionError(ccSwitchErrorMessage(cause))
          }
        })
    }
    const onFocus = (): void => read()
    refreshCurrent.current = () => read(false)
    const unsubscribeLaunch = subscribeStructuredAgentLaunchStatus((changed) => {
      if (changed === null || changed.includes(sessionId)) {
        read()
      }
    })
    const status = getStructuredAgentSessionStatusFeed({ kind: 'local' })
    const releaseStatus = status.activate()
    let workStamp: string | undefined
    const unsubscribe = status.subscribeSession(sessionId, () => {
      const summary = status.getSnapshot().get(sessionId)
      const next = JSON.stringify([
        summary?.status,
        summary?.hostExecutionOwned,
        summary?.hostExecutionPhase,
        summary?.stopping,
        summary?.statusStartedAt,
        summary?.status === 'idle' ? summary.updatedAt : null
      ])
      if (next !== workStamp) {
        workStamp = next
        read()
      }
    })
    const unsubscribeAccountSync = subscribeProviderAccountSync((event) => {
      if (event.kind === 'session-route-changed') {
        if (event.sessionId === sessionId && !writing.current) {
          read(false)
        }
        return
      }
      if (event.provider !== app && event.sessionId !== sessionId) {
        return
      }
      read(false)
    })
    read(false)
    refreshCatalog()
    window.addEventListener('focus', onFocus)
    return () => {
      disposed = true
      refreshCurrent.current = () => {}
      window.removeEventListener('focus', onFocus)
      unsubscribeAccountSync()
      unsubscribeLaunch()
      unsubscribe()
      releaseStatus()
    }
  }, [api, app, sessionId, refreshCatalog, hasProvider])

  const select = (
    route: CcSwitchRoute | null,
    nativeModel?: string,
    modelPicked?: true,
    nativeEffort?: string
  ): Promise<void> => {
    if (!api || !sessionId || current.current !== sessionId || writing.current) {
      return Promise.reject(new Error('当前会话暂时不能修改 API 来源。'))
    }
    writing.current = true
    revision.current++
    setBusy(true)
    const previousSelection = selection
    const changingProvider = previousSelection?.route?.providerId !== route?.providerId
    setSelection(
      (prev) =>
        prev && {
          ...prev,
          route,
          ...(changingProvider ? { nativeAccount: undefined, effectiveRoute: undefined } : {})
        }
    )
    return Promise.resolve()
      .then(() =>
        api.select({
          sessionId,
          route,
          ...(nativeModel ? { nativeModel } : {}),
          ...(nativeEffort ? { nativeEffort } : {}),
          ...(modelPicked ? { modelPicked } : {})
        })
      )
      .then(async (next) => {
        if (current.current !== sessionId) {
          throw new Error('会话已经切换，请在原会话检查选择。')
        }
        clearPendingProviderAccountSwitch(sessionId)
        setSelection(next)
        publishCcSwitchSelection(sessionId, next)
        setSelectionError(null)
        publishProviderAccountSync({ kind: 'session-route-changed', sessionId })
        await recordSelectedNativeChatModel({ sessionId, app, next, nativeModel, nativeEffort })
      })
      .catch((cause: unknown) => {
        const error = ccSwitchErrorMessage(cause)
        if (current.current === sessionId) {
          setSelection(previousSelection)
          setSelectionError(error)
        }
        throw new Error(error)
      })
      .finally(() => {
        writing.current = false
        setBusy(false)
        refreshCurrent.current()
      })
  }

  const localChatId = window.api?.ccSwitch?.switchDraft ? sessionId : undefined
  const canSwitchDraft = Boolean(
    localChatId &&
    isBlankDraft !== false &&
    (app ? selection?.canSwitchDraft === true : isBlankDraft === true)
  )
  const startChat = async (
    client: ModelRouteClientApp,
    route: CcSwitchRoute | null,
    model?: string,
    antigravityAccountId?: string,
    effort?: string
  ): Promise<void> => {
    if (!sessionId || current.current !== sessionId) {
      throw new Error('当前会话暂时不能创建新的模型会话。')
    }
    await startNativeChatModelRoute({
      sessionId,
      hasApi: Boolean(api || window.api?.ccSwitch),
      client,
      route,
      model,
      antigravityAccountId,
      effort
    })
  }

  return {
    localChatId,
    canSwitchDraft,
    app,
    currentClientApp,
    available: Boolean(currentClientApp && window.api?.ccSwitch),
    providers,
    selection,
    error: selectionError ?? catalog.error,
    busy,
    refresh,
    select,
    startChat
  }
}

export type NativeChatCcSwitchControl = Omit<
  ReturnType<typeof useNativeChatCcSwitch>,
  'currentClientApp' | 'localChatId' | 'canSwitchDraft'
> & {
  localChatId?: string
  canSwitchDraft?: boolean
  currentClientApp?: ModelRouteClientApp
}
