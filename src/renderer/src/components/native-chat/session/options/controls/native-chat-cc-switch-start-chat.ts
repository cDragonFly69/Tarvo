import { syncHomeBotLaunchFromSession } from '@/components/bots/bot-home-model-sync'
import { rememberChatSelection } from '@/lib/agent-session/launch/recent-chat-selection'
import { openModelRouteChat } from '@/lib/agent-session/launch/open-model-route-chat'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import { botNativeEffort } from '../../../../../../../shared/bots/bot-launch'
import type {
  CcSwitchApp,
  CcSwitchRoute,
  CcSwitchSelection
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

export async function recordSelectedNativeChatModel(input: {
  sessionId: string
  app: CcSwitchApp | undefined
  next: CcSwitchSelection
  nativeModel?: string
  nativeEffort?: string
}): Promise<void> {
  const model = input.next.route?.model ?? input.nativeModel
  if (!input.app || !model) {
    return
  }
  rememberChatSelection({
    agent: input.app,
    model,
    route: input.next.route ?? undefined,
    effort: input.next.route?.effort ?? input.nativeEffort
  })
  await syncHomeBotLaunchFromSession({
    sessionId: input.sessionId,
    app: input.app,
    model,
    providerId: input.next.route?.providerId,
    effort: input.next.route?.effort ?? botNativeEffort(input.nativeEffort)
  })
}

export function ccSwitchErrorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': Error: /,
    ''
  )
}

export async function startNativeChatModelRoute(input: {
  sessionId: string
  hasApi: boolean
  client: ModelRouteClientApp
  route: CcSwitchRoute | null
  model?: string
  antigravityAccountId?: string
  effort?: string
}): Promise<void> {
  const { sessionId, client, route, model, antigravityAccountId, effort } = input
  if (client === 'antigravity') {
    if (route) {
      await openModelRouteChat(sessionId, 'antigravity', route, model, effort)
      return
    }
    if (antigravityAccountId) {
      await callAntigravityAccounts(
        { kind: 'local' },
        { runtime: 'host' },
        'Select',
        antigravityAccountId
      )
    }
    await openModelRouteChat(sessionId, 'antigravity', null, model, effort)
    return
  }
  if (client === 'grok') {
    await openModelRouteChat(sessionId, client, null, model, effort)
    return
  }
  if (client === 'dsh') {
    await openModelRouteChat(sessionId, client, route, model, effort)
    return
  }
  if (!input.hasApi) {
    throw new Error('当前会话暂时不能创建新的模型会话。')
  }
  await openModelRouteChat(sessionId, client, route, model, effort)
}
