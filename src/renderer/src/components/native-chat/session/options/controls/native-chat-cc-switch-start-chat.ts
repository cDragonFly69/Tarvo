import { openModelRouteChat } from '@/lib/agent-session/launch/open-model-route-chat'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import type { CcSwitchRoute } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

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
