// Set tray attention before gates and fan out to phones before desktop early returns.
import type { BrowserWindow } from 'electron'
import type {
  NotificationDispatchRequest,
  NotificationDispatchResult,
  NotificationSettings
} from '../../shared/notifications/notification-settings-types'
import type { TavroRuntimeService } from '../runtime/tavro-runtime'
import {
  buildNotificationOptions,
  notificationNeedsSlackReplyCheck
} from '../ipc/notifications/notification-options'
import { translateMain } from '../i18n/main-i18n'
import { toHostSessionPaneKey } from '../../shared/workspace-layout/terminal-surface-id'
import { notificationDeliveryId } from '../../shared/notifications/notification-delivery-id'
import {
  rustEvaluateNotificationDelivery,
  type NotificationCooldownEntry
} from './rust-notification-policy-client'

type NativeNotificationReservation = {
  isCurrent: () => boolean
  release: () => void
}

export type NotificationDeliveryDependencies = {
  readNotificationSettings: () => NotificationSettings
  findActiveWindow: () => BrowserWindow | null
  isWindowVisible: (window: BrowserWindow | null) => boolean
  setTrayAttention: (attention: boolean) => void
  isNotificationSupported: () => boolean
  dispatchMobileNotification: TavroRuntimeService['dispatchMobileNotification'] | null
  readAuthorizationStatus: () => Promise<
    'authorized' | 'denied' | 'not-determined' | 'unknown' | null
  >
  recordDeliveryOutcome: (outcome: 'delivered' | 'failed') => void
  deliverNative: (
    request: NotificationDispatchRequest,
    options: ReturnType<typeof buildNotificationOptions>,
    settings: NotificationSettings
  ) => NotificationDispatchResult | Promise<NotificationDispatchResult>
  platform: NodeJS.Platform
  now: () => number
  reserveNative?: (
    request: NotificationDispatchRequest
  ) => NativeNotificationReservation | undefined
  wasRead?: (request: NotificationDispatchRequest) => boolean
  /** Called for each actual desktop banner or mobile alert. */
  recordAnnounced?: (request: NotificationDispatchRequest) => void
  /** Whether the chat behind a structured notification answers a Slack thread. */
  repliesInSlack?: (sessionId: string) => boolean
}

export type NotificationDeliveryService = {
  dispatch: (
    request: NotificationDispatchRequest
  ) => NotificationDispatchResult | Promise<NotificationDispatchResult>
}

export function createNotificationDeliveryService(
  deps: NotificationDeliveryDependencies
): NotificationDeliveryService {
  let recentDesktopCooldowns: NotificationCooldownEntry[] = []
  let recentMobileCooldowns: NotificationCooldownEntry[] = []

  const deliverNativeAndRecord = (
    request: NotificationDispatchRequest,
    options: ReturnType<typeof buildNotificationOptions>,
    settings: NotificationSettings,
    reservation?: NativeNotificationReservation
  ): NotificationDispatchResult | Promise<NotificationDispatchResult> => {
    const recordIfDelivered = (result: NotificationDispatchResult): NotificationDispatchResult => {
      if (result.delivered && reservation?.isCurrent() === false) {
        return { delivered: false, reason: 'already-read' }
      }
      if (result.delivered) {
        deps.recordAnnounced?.(request)
      }
      return result
    }
    const result = deps.deliverNative(request, options, settings)
    return result instanceof Promise ? result.then(recordIfDelivered) : recordIfDelivered(result)
  }

  return {
    dispatch: (request) => {
      if (request.executionHost && request.notificationId) {
        request = {
          ...request,
          notificationId: notificationDeliveryId(request.notificationId, request.executionHost)
        }
      }

      const settings = deps.readNotificationSettings()
      const browserWindow = deps.findActiveWindow()
      const windowVisible = deps.isWindowVisible(browserWindow)
      const windowFocused = Boolean(browserWindow && browserWindow.isFocused())
      const nowMs = deps.now()

      const decision = rustEvaluateNotificationDelivery({
        source: request.source,
        ...(request.agentState !== undefined ? { agentState: request.agentState } : {}),
        ...(request.executionHost !== undefined ? { executionHost: request.executionHost } : {}),
        ...(request.attentionKey !== undefined ? { attentionKey: request.attentionKey } : {}),
        ...(request.worktreeId !== undefined ? { worktreeId: request.worktreeId } : {}),
        ...(request.worktreeLabel !== undefined ? { worktreeLabel: request.worktreeLabel } : {}),
        ...(request.notificationSourceId !== undefined
          ? { notificationSourceId: request.notificationSourceId }
          : {}),
        isActiveWorktree: Boolean(request.isActiveWorktree),
        windowVisible,
        windowFocused,
        wasRead: Boolean(deps.wasRead?.(request)),
        mobileDeliveredByHost: Boolean(request.mobileDeliveredByHost),
        hasMobileDispatcher: Boolean(deps.dispatchMobileNotification),
        notificationSupported: deps.isNotificationSupported(),
        nowMs,
        settings: {
          enabled: settings.enabled,
          agentTaskComplete: settings.agentTaskComplete,
          agentNeedsInput: settings.agentNeedsInput,
          terminalBell: settings.terminalBell,
          suppressWhenFocused: settings.suppressWhenFocused,
          mutedNotificationSourceIds: settings.mutedNotificationSourceIds
        },
        recentDesktopCooldowns,
        recentMobileCooldowns
      })

      recentDesktopCooldowns = decision.updatedDesktopCooldowns
      recentMobileCooldowns = decision.updatedMobileCooldowns

      if (decision.suppressReason === 'already-read') {
        return { delivered: false, reason: 'already-read' }
      }

      // Desktop gates must not suppress tray attention.
      if (decision.shouldSetTrayAttention) {
        deps.setTrayAttention(true)
      }

      let notificationOptions: ReturnType<typeof buildNotificationOptions> | undefined
      const readNotificationOptions = (): ReturnType<typeof buildNotificationOptions> => {
        if (!notificationOptions) {
          const sessionId = request.structuredOrigin?.sessionId
          notificationOptions = buildNotificationOptions(
            sessionId &&
              notificationNeedsSlackReplyCheck(request) &&
              deps.repliesInSlack?.(sessionId)
              ? { ...request, agentRepliesInSlack: true }
              : request,
            translateMain
          )
        }
        return notificationOptions
      }

      // Desktop focus need not silence phones; execution hosts retire their own delivered alerts.
      if (decision.shouldDispatchMobile && deps.dispatchMobileNotification) {
        const options = readNotificationOptions()
        deps.dispatchMobileNotification({
          type: 'notification',
          emittedAt: nowMs,
          source: request.source,
          ...(!decision.desktopAllowed ? { desktopAllowed: false } : {}),
          title: options.title,
          body: options.body,
          worktreeId: request.worktreeId,
          ...(request.workspaceExecutionHostId !== undefined
            ? { workspaceExecutionHostId: request.workspaceExecutionHostId }
            : {}),
          // The phone asks the execution host for tabs, which never name this window's mirror tabs.
          ...(request.paneKey ? { paneKey: toHostSessionPaneKey(request.paneKey) } : {}),
          ...(request.executionHost ? { executionHost: request.executionHost } : {}),
          ...(request.notificationId ? { notificationId: request.notificationId } : {}),
          // Push needs real agent state to distinguish input/completion and silence running agents.
          ...(request.agentState ? { agentState: request.agentState } : {}),
          ...(request.attentionKey ? { attentionKey: request.attentionKey } : {}),
          ...(request.structuredOrigin ? { structuredOrigin: request.structuredOrigin } : {})
        })
        deps.recordAnnounced?.(request)
      }

      if (!decision.shouldDeliverDesktop) {
        const reason =
          decision.suppressReason === 'disabled' ||
          decision.suppressReason === 'host-muted' ||
          decision.suppressReason === 'source-disabled' ||
          decision.suppressReason === 'suppressed-focus' ||
          decision.suppressReason === 'cooldown' ||
          decision.suppressReason === 'not-supported'
            ? decision.suppressReason
            : 'disabled'
        return {
          delivered: false,
          reason
        }
      }

      const reservation = deps.reserveNative?.(request)
      const deliverNative = () =>
        deliverNativeAndRecord(request, readNotificationOptions(), settings, reservation)
      try {
        // macOS swallows denied/undecided notifications; allow the renderer fallback instead.
        const result =
          deps.platform !== 'darwin'
            ? deliverNative()
            : deps.readAuthorizationStatus().then((authorization) => {
                if (deps.wasRead?.(request) || reservation?.isCurrent() === false) {
                  return { delivered: false, reason: 'already-read' } as const
                }
                if (authorization === 'denied' || authorization === 'not-determined') {
                  deps.recordDeliveryOutcome('failed')
                  return { delivered: false, reason: 'blocked-by-system' } as const
                }
                return deliverNative()
              })
        if (result instanceof Promise) {
          return result.finally(() => reservation?.release())
        }
        reservation?.release()
        return result
      } catch (error) {
        reservation?.release()
        throw error
      }
    }
  }
}
