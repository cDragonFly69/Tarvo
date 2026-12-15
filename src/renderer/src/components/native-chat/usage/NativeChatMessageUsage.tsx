import { Database } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import {
  totalUsageTokens,
  type AgentSessionTurnUsage
} from '../../../../../shared/agent-session/conversation-context/agent-session-turn-usage'
import { contextTokensFromUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { formatContextTokenCount } from '../../../../../shared/native-chat/native-chat-context-usage-summary'

const tokenFormat = new Intl.NumberFormat('en-US')

export function NativeChatMessageUsage({
  usage,
  model,
  provider
}: {
  usage?: AgentSessionTurnUsage
  model?: string
  provider?: string
}): React.JSX.Element {
  const t = useTranslate()
  const tokens = usage?.tokens
  const total = tokens ? totalUsageTokens(tokens) : null
  const input = tokens ? contextTokensFromUsage(tokens) : 0
  const unknown = t('components.native-chat.messageUsage.unknown', 'Not recorded')
  const label = t('components.native-chat.messageUsage.label', 'Usage')
  const tokenLabel = (value: string) =>
    t('components.native-chat.messageUsage.tokens', '{{value0}} tok', { value0: value })
  const compactTotal = total === null ? '' : tokenLabel(formatContextTokenCount(total))
  const rows = [
    [
      t('components.native-chat.messageUsage.provider', 'Provider / requested model'),
      `${usage?.provider ?? provider ?? unknown} / ${usage?.model ?? model ?? unknown}`
    ],
    [
      t('components.native-chat.messageUsage.cacheHit', 'Cache hit'),
      tokens && input > 0 ? `${((tokens.cacheReadInputTokens / input) * 100).toFixed(1)}%` : '—'
    ],
    [
      t('components.native-chat.messageUsage.input', 'Uncached input'),
      tokens ? tokenLabel(tokenFormat.format(tokens.inputTokens)) : '—'
    ],
    [
      t('components.native-chat.messageUsage.cacheRead', 'Cache read'),
      tokens ? tokenLabel(tokenFormat.format(tokens.cacheReadInputTokens)) : '—'
    ],
    ...(tokens && tokens.cacheCreationInputTokens > 0
      ? [
          [
            t('components.native-chat.messageUsage.cacheWrite', 'Cache write'),
            tokenLabel(tokenFormat.format(tokens.cacheCreationInputTokens))
          ]
        ]
      : []),
    [
      t('components.native-chat.messageUsage.output', 'Output'),
      tokens ? tokenLabel(tokenFormat.format(tokens.outputTokens)) : '—'
    ]
  ]
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-native-chat-message-usage
          aria-label={label}
          title={label}
          className="icon-control flex h-8 max-w-full min-w-0 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-xs text-chat-foreground-faint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
        >
          <Database className="size-4 shrink-0" />
          <span className="truncate">
            {label}
            {total === null ? '' : ` ${compactTotal}`}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        tone="readout"
        side="top"
        align="end"
        className="w-80 max-w-[calc(100vw-2rem)]"
      >
        <div className="p-3 text-xs">
          <div className="mb-3 flex items-center justify-between gap-3 border-b border-border pb-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Database className="size-4" />
              {usage?.scope === 'last-request'
                ? t('components.native-chat.messageUsage.lastRequest', 'Latest request usage')
                : t('components.native-chat.messageUsage.turn', 'Turn usage')}
            </span>
            <span className="shrink-0 tabular-nums">
              {total === null ? '—' : tokenLabel(tokenFormat.format(total))}
            </span>
          </div>
          <dl className="space-y-1.5">
            {rows.map(([name, value]) => (
              <div key={name} className="grid grid-cols-2 gap-3">
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="min-w-0 text-right break-words tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {!usage ? (
            <p className="mt-3 text-muted-foreground">
              {t(
                'components.native-chat.messageUsage.missing',
                'No usage was recorded for this reply.'
              )}
            </p>
          ) : null}
          {usage?.scope === 'last-request' ? (
            <p className="mt-3 text-muted-foreground">
              {t(
                'components.native-chat.messageUsage.partial',
                'Only the latest request was recorded; this is not the whole turn.'
              )}
            </p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
