// Keeps a bot's default model and its Home Chat session route in step.
import { toast } from 'sonner'
import { publishCcSwitchSelection } from '@/hooks/use-cc-switch-providers'
import {
  clearPendingProviderAccountSwitch,
  publishProviderAccountSync
} from '@/lib/provider-accounts/provider-account-sync'
import { followSelectedAccount } from '@/lib/provider-accounts/chat-selected-account-follow'
import { readHostBots, updateBot } from '@/lib/bot-catalog'
import {
  botHomeModelSelection,
  botLaunchForModel,
  type BotLaunch
} from '../../../../shared/bots/bot-launch'
import type { CcSwitchApp } from '../../../../shared/cc-switch/cc-switch-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

export async function applyBotLaunchToHomeChat(
  sessionId: string,
  launch: BotLaunch
): Promise<void> {
  const selection = botHomeModelSelection(sessionId, launch)
  const api = window.api?.ccSwitch
  if (!selection || !api) {
    return
  }
  const result = await api.select(selection)
  if (!selection.route) {
    // A bot's settings name the selected account, so its chat moves there with them.
    await followSelectedAccount(sessionId)
  }
  clearPendingProviderAccountSwitch(sessionId)
  publishCcSwitchSelection(sessionId, result)
  publishProviderAccountSync({ kind: 'session-route-changed', sessionId })
}

export async function syncHomeBotLaunchFromSession(input: {
  sessionId: string
  app: CcSwitchApp
  model: string
  providerId?: string
  effort?: string
}): Promise<void> {
  const home = readHostBots(LOCAL_EXECUTION_HOST_ID).find(
    (bot) => bot.chatSessionId === input.sessionId && bot.agent === input.app
  )
  if (!home) {
    return
  }
  try {
    const launch = botLaunchForModel(
      home.launch,
      input.app,
      input.model,
      input.providerId,
      input.effort
    )
    await updateBot(home, { launch })
  } catch (cause) {
    // The session has committed. A failed default write must not roll it back.
    toast.error(
      (cause instanceof Error ? cause.message : String(cause)).replace(
        /^Error invoking remote method '[^']+': Error: /,
        ''
      )
    )
  }
}
