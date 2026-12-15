import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { callBotRpc, type BotRef } from '@/lib/bot-hosts'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { BotChatTreeRead } from '../../../../shared/bots/bot-chat-tree'
import { antigravityGatewayAccountId } from '../../../../shared/cc-switch/cc-switch-subscriptions'
import type { CcSwitchProvider } from '../../../../shared/cc-switch/cc-switch-types'
import { botMentionChatsMatching } from '../../../../shared/bots/bot-mention-context'
import {
  workerMentionName,
  workerMentionToken,
  type BotWorkerMention
} from '../../../../shared/bots/bot-worker-mention'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import {
  formatProviderSourceQuotaNumbers,
  resolveProviderSourceRateLimits
} from '../native-chat/session/options/controls/provider-source-account-quota'
import { isProviderAccountAuth } from '../native-chat/session/options/controls/provider-auth-mode'

export function workerMentionDetail(
  worker: BotWorkerMention,
  providers: readonly CcSwitchProvider[],
  usage: Pick<Parameters<typeof resolveProviderSourceRateLimits>[0], 'rateLimits' | 'settings'>
): string {
  const id = worker.providerId
  const gateway = id && antigravityGatewayAccountId(id)
  const provider =
    providers.find((entry) => entry.id === id) ??
    (id && isProviderAccountAuth({ id })
      ? {
          id,
          name: worker.providerLabel ?? '',
          current: gateway === 'current',
          models: [],
          subscription: true as const
        }
      : undefined)
  const reading = provider
    ? resolveProviderSourceRateLimits({
        app: gateway ? 'antigravity' : worker.agent,
        provider,
        ...usage
      })
    : null
  const remainingPercent = formatProviderSourceQuotaNumbers(reading)[0]?.remainingPercent
  return [
    worker.providerLabel ?? provider?.name ?? id,
    worker.model,
    worker.effort,
    remainingPercent === undefined ? undefined : `${remainingPercent}%`
  ]
    .filter(Boolean)
    .join(' · ')
}

export function useBotWorkerMentions(owner: BotRef | undefined, query: string | null) {
  const hostId = query === null ? undefined : owner?.hostId
  const botId = owner?.id
  const [rows, setRows] = useState<BotWorkerMention[]>([])
  useEffect(() => {
    if (!hostId || !botId) {
      return
    }
    let disposed = false
    void callBotRpc<BotChatTreeRead>({ hostId }, 'bots.chatTree', {
      botId,
      workerMentions: true
    }).then(
      (result) => {
        if (!disposed) {
          setRows(result.workerMentions ?? [])
        }
      },
      (error: unknown) => {
        if (!disposed) {
          toast.error(error instanceof Error ? error.message : String(error))
        }
      }
    )
    return () => {
      disposed = true
      setRows([])
    }
  }, [botId, hostId])
  const local = hostId === LOCAL_EXECUTION_HOST_ID
  const rateLimits = useAppStore((state) => (local ? state.rateLimits : null))
  const settings = useAppStore((state) => (local ? state.settings : null))
  const claude = useCcSwitchProviders(
    local && rows.some((row) => row.agent === 'claude') ? 'claude' : undefined
  )
  const codex = useCcSwitchProviders(
    local && rows.some((row) => row.agent === 'codex') ? 'codex' : undefined
  )
  return useMemo(() => {
    if (!hostId || query === null) {
      return []
    }
    const mentions = rows.map((worker) => {
      const app = worker.agent
      const providers = app === 'claude' ? claude.providers : app === 'codex' ? codex.providers : []
      const name = workerMentionName(worker)
      const note = workerMentionDetail(worker, providers, { rateLimits, settings })
      return {
        key: workerMentionToken(worker),
        name,
        icon: null,
        note,
        detail: worker.title,
        search: [worker.dispatchId, worker.title, app, note].join(' ')
      }
    })
    return botMentionChatsMatching(mentions, query)
  }, [hostId, query, rows, claude.providers, codex.providers, rateLimits, settings])
}
