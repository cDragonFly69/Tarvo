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
  dedupeWorkerMentionsByRoute,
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

function workerMentionRemainingPercent(
  worker: BotWorkerMention,
  providers: readonly CcSwitchProvider[],
  usage: Pick<Parameters<typeof resolveProviderSourceRateLimits>[0], 'rateLimits' | 'settings'>
): {
  provider: CcSwitchProvider | { id: string; name: string } | undefined
  remainingPercent: number | undefined
} {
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
  return {
    provider,
    remainingPercent: formatProviderSourceQuotaNumbers(reading)[0]?.remainingPercent
  }
}

export function workerMentionDetail(
  worker: BotWorkerMention,
  providers: readonly CcSwitchProvider[],
  usage: Pick<Parameters<typeof resolveProviderSourceRateLimits>[0], 'rateLimits' | 'settings'>
): string {
  const { provider, remainingPercent } = workerMentionRemainingPercent(worker, providers, usage)
  return [
    worker.providerLabel ?? provider?.name ?? worker.providerId,
    worker.model,
    worker.effort,
    remainingPercent === undefined ? undefined : `${remainingPercent}%`
  ]
    .filter(Boolean)
    .join(' · ')
}

export function buildBotWorkerMentionOptions(
  rows: readonly BotWorkerMention[],
  providersByApp: Partial<Record<BotWorkerMention['agent'], readonly CcSwitchProvider[]>>,
  usage: Pick<Parameters<typeof resolveProviderSourceRateLimits>[0], 'rateLimits' | 'settings'>
) {
  return dedupeWorkerMentionsByRoute(rows).map((worker) => {
    const providers = providersByApp[worker.agent] ?? []
    const name = workerMentionName(worker)
    const { remainingPercent } = workerMentionRemainingPercent(worker, providers, usage)
    const note = [
      remainingPercent === undefined ? undefined : `${remainingPercent}%`,
      worker.title.trim() || undefined
    ]
      .filter(Boolean)
      .join(' · ')
    const detail = workerMentionDetail(worker, providers, usage)
    return {
      key: workerMentionToken(worker),
      name,
      icon: null,
      ...(worker.status ? { status: worker.status } : {}),
      note: note || undefined,
      detail: [detail, worker.title.trim() || undefined].filter(Boolean).join(' · '),
      search: [
        name,
        worker.providerLabel,
        worker.model,
        worker.effort,
        worker.title,
        worker.agent,
        worker.dispatchId,
        worker.status,
        note
      ]
        .filter(Boolean)
        .join(' ')
    }
  })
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
    const mentions = buildBotWorkerMentionOptions(
      rows,
      { claude: claude.providers, codex: codex.providers },
      { rateLimits, settings }
    )
    return botMentionChatsMatching(mentions, query)
  }, [hostId, query, rows, claude.providers, codex.providers, rateLimits, settings])
}
