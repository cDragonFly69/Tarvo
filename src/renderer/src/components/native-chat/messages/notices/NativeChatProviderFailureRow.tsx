import { useId, useState } from 'react'
import { AlertCircle, Copy } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { AgentSessionFailureFact } from '../../../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureDetailText } from '../../../../../../shared/agent-session/failures/agent-session-failure-quoted-detail'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { useNativeChatUsageLimitActions } from '../../usage/NativeChatUsageLimitActions'
import { NativeChatNoticeAuthRecovery } from '../../antigravity-auth/NativeChatAntigravityAuthRecovery'
import { NativeChatInterruptedContinueButton } from '../../usage/NativeChatInterruptedContinue'
import { useNativeChatFailureActions } from './native-chat-failure-actions-context'
import {
  parseNativeChatProviderFailure,
  type NativeChatProviderFailureParse
} from './native-chat-provider-failure-view'
import { NativeChatQuotaSwitchPopover } from './NativeChatQuotaSwitchPopover'
import type { QuotaSwitchTab } from './quota-switch-model'

function failureTitle(
  t: Translate,
  kind: NativeChatProviderFailureParse['kind'],
  provider: string
): string {
  switch (kind) {
    case 'quota':
      return t(
        'components.native-chat.providerFailure.quota',
        "{{provider}} is out of quota and couldn't finish this response.",
        { provider }
      )
    case 'rate-limit':
      return t(
        'components.native-chat.providerFailure.rateLimit',
        "{{provider}} was rate-limited and couldn't continue right now.",
        { provider }
      )
    case 'auth':
      return t(
        'components.native-chat.providerFailure.auth',
        "{{provider}}'s sign-in has expired. Sign in again.",
        { provider }
      )
    case 'network':
      return t(
        'components.native-chat.providerFailure.network',
        "{{provider}}'s network connection dropped before this response finished.",
        { provider }
      )
    default:
      return t(
        'components.native-chat.providerFailure.unknown',
        "{{provider}} couldn't finish this response.",
        { provider }
      )
  }
}

function retryLines(t: Translate, block: NativeChatTextBlock): string[] {
  const attempts = block.providerRetry?.attempts ?? []
  const lines = attempts.map((attempt, index) => {
    const label =
      attempt.attempt !== undefined
        ? attempt.maxRetries !== undefined
          ? t(
              'components.native-chat.providerFailure.retryAttemptOf',
              'Attempt {{attempt}}/{{maxRetries}}',
              { attempt: attempt.attempt, maxRetries: attempt.maxRetries }
            )
          : t('components.native-chat.providerFailure.retryAttempt', 'Attempt {{attempt}}', {
              attempt: attempt.attempt
            })
        : t('components.native-chat.providerFailure.retryAttemptNumber', 'Attempt {{count}}', {
            count: index + 1
          })
    const details = [
      attempt.status !== undefined ? `HTTP ${attempt.status}` : null,
      attempt.error ?? null,
      attempt.cause ?? null
    ].filter((part): part is string => Boolean(part && part.trim()))
    return details.length > 0 ? `${label} · ${details.join(' · ')}` : label
  })
  if (lines.length === 0 && block.providerRetry?.count) {
    lines.push(
      t(
        'components.native-chat.providerFailure.retriedCount',
        'Retried automatically {{count}} times',
        { count: block.providerRetry.count }
      )
    )
  }
  return lines
}

function diagnosticCopyText(
  t: Translate,
  parsed: NativeChatProviderFailureParse,
  block: NativeChatTextBlock,
  title: string
): string {
  const header = [
    title,
    parsed.status !== null ? `HTTP ${parsed.status}` : null,
    parsed.requestId
      ? `${t('components.native-chat.providerFailure.requestId', 'Request ID')}: ${parsed.requestId}`
      : null,
    parsed.url ? `URL: ${parsed.url}` : null,
    parsed.cfRay ? `CF-Ray: ${parsed.cfRay}` : null
  ].filter((line): line is string => Boolean(line))
  const retries = retryLines(t, block)
  return [
    header.join('\n'),
    parsed.rawText,
    ...(retries.length > 0
      ? [
          `${t('components.native-chat.providerFailure.retryLog', 'Retry log')}:\n${retries.join('\n')}`
        ]
      : [])
  ]
    .filter(Boolean)
    .join('\n\n')
}

type RowAction = {
  key: string
  className: string
  label: string
  onClick: () => void
}

export function NativeChatProviderFailureRow({
  block,
  failure,
  text,
  agentName,
  resolved = false,
  continueOffered = false,
  onContinue
}: {
  block: NativeChatTextBlock
  failure?: AgentSessionFailureFact
  /** The row's host-written sentence, used when no provider diagnostic exists. */
  text?: string
  agentName?: string
  resolved?: boolean
  continueOffered?: boolean
  onContinue?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const failureActions = useNativeChatFailureActions()
  const usageActions = useNativeChatUsageLimitActions()
  const [detailsShown, setDetailsShown] = useState(false)
  const [copied, setCopied] = useState(false)
  const [quotaPopoverOpen, setQuotaPopoverOpen] = useState(false)
  const [quotaPopoverTab, setQuotaPopoverTab] = useState<QuotaSwitchTab>('accounts')
  const detailsId = useId()
  const parsed = parseNativeChatProviderFailure({
    detail: agentSessionFailureDetailText(failure),
    text: block.text || text,
    frameHead: block.providerFrame?.payload.head,
    agentName,
    provider: block.providerFrame?.provider,
    fallbackProvider: t('components.native-chat.providerFailure.defaultProvider', 'Provider')
  })
  const title = failureTitle(t, parsed.kind, parsed.provider)
  const subline = [
    parsed.remainingQuota
      ? t('components.native-chat.providerFailure.remainingQuota', 'Remaining quota {{amount}}', {
          amount: parsed.remainingQuota
        })
      : null,
    block.providerRetry?.count
      ? t(
          'components.native-chat.providerFailure.retriedCount',
          'Retried automatically {{count}} times',
          { count: block.providerRetry.count }
        )
      : null
  ].filter((part): part is string => Boolean(part))

  const switchAction = failureActions.switchAccountOrModel ?? usageActions?.switchModel
  const retryAction = failureActions.retry
  const isQuotaFailure = parsed.kind === 'quota' || parsed.kind === 'rate-limit'
  const actions: RowAction[] = []
  if (!resolved && isQuotaFailure) {
    actions.push(
      {
        key: 'switch-account',
        className:
          'rounded-sm text-chat-file-link transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        label: t('components.native-chat.providerFailure.switchAccount', 'Switch account'),
        onClick: () => {
          setQuotaPopoverTab('accounts')
          setQuotaPopoverOpen(true)
        }
      },
      {
        key: 'switch-model',
        className:
          'rounded-sm text-chat-file-link transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        label: t('components.native-chat.providerFailure.switchModel', 'Switch model'),
        onClick: () => {
          setQuotaPopoverTab('models')
          setQuotaPopoverOpen(true)
        }
      }
    )
  } else if (!resolved && switchAction) {
    actions.push({
      key: 'switch',
      className:
        'rounded-sm text-chat-file-link transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      label: t(
        'components.native-chat.providerFailure.switchAccountOrModel',
        'Switch account / model'
      ),
      onClick: () =>
        switchAction(failure?.kind === 'codexOfficialClientRequired' ? 'providers' : undefined)
    })
  }
  if (!resolved && retryAction) {
    actions.push({
      key: 'retry',
      className:
        'rounded-sm text-chat-foreground transition-colors hover:text-chat-foreground-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      label: t('components.native-chat.providerFailure.retry', 'Retry'),
      onClick: retryAction
    })
  }
  const detailsLabel =
    parsed.status !== null
      ? t(
          'components.native-chat.providerFailure.viewDetailsWithStatus',
          'View technical details (HTTP {{status}})',
          { status: parsed.status }
        )
      : t('components.native-chat.providerFailure.viewDetails', 'View technical details')
  const copyDiagnostics = async (): Promise<void> => {
    try {
      await window.api.ui.writeClipboardText(diagnosticCopyText(t, parsed, block, title))
      setCopied(true)
    } catch {
      // Leave the button ready to try again when the clipboard is unavailable.
    }
  }
  const technicalFields = [
    parsed.status !== null ? `HTTP ${parsed.status}` : null,
    parsed.requestId
      ? `${t('components.native-chat.providerFailure.requestId', 'Request ID')}: ${parsed.requestId}`
      : null,
    parsed.url ? `URL: ${parsed.url}` : null,
    parsed.cfRay ? `CF-Ray: ${parsed.cfRay}` : null
  ].filter((line): line is string => Boolean(line))
  const retryLog = retryLines(t, block)

  return (
    <div
      data-native-chat-provider-failure={parsed.kind}
      className="min-w-0 max-w-full select-text text-sm text-chat-foreground"
    >
      <div className="flex min-w-0 items-start gap-2">
        <AlertCircle aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-chat-error-icon" />
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="font-medium leading-snug text-chat-foreground-strong">{title}</span>
            {subline.length > 0 ? (
              <span className="text-xs tabular-nums text-muted-foreground [overflow-wrap:anywhere]">
                {subline.join(' · ')}
              </span>
            ) : null}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            {actions.map((action, index) => (
              <span key={action.key} className="inline-flex items-center gap-x-2">
                {index > 0 ? (
                  <span aria-hidden="true" className="text-chat-foreground-faint">
                    ·
                  </span>
                ) : null}
                <button type="button" className={action.className} onClick={action.onClick}>
                  {action.label}
                </button>
              </span>
            ))}
            {actions.length > 0 ? (
              <span aria-hidden="true" className="text-chat-foreground-faint">
                ·
              </span>
            ) : null}
            <button
              type="button"
              aria-expanded={detailsShown}
              aria-controls={detailsId}
              onClick={() => setDetailsShown((shown) => !shown)}
              className="inline-flex items-center gap-1 rounded-sm text-chat-foreground-faint transition-colors hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-block transition-transform duration-150 ease-out',
                  detailsShown && 'rotate-90'
                )}
              >
                ›
              </span>
              {detailsLabel}
            </button>
          </div>
          {!resolved && isQuotaFailure ? (
            <NativeChatQuotaSwitchPopover
              open={quotaPopoverOpen}
              onOpenChange={setQuotaPopoverOpen}
              activeTab={quotaPopoverTab}
              onTabChange={setQuotaPopoverTab}
              anchor={<span className="block h-0 w-0" aria-hidden="true" />}
              onRetry={retryAction}
            />
          ) : null}
          {detailsShown ? (
            <div
              id={detailsId}
              data-native-chat-provider-details=""
              className="mt-2 space-y-2 rounded-md bg-muted/30 px-2.5 py-2 text-chat-foreground-faint"
            >
              {technicalFields.length > 0 ? (
                <div className="space-y-0.5 font-mono text-chat-code">
                  {technicalFields.map((line) => (
                    <p key={line} className="[overflow-wrap:anywhere]">
                      {line}
                    </p>
                  ))}
                </div>
              ) : null}
              <pre
                data-native-chat-code-content
                className="scrollbar-sleek max-h-56 overflow-auto whitespace-pre-wrap font-mono text-chat-code text-chat-foreground [overflow-wrap:anywhere]"
              >
                {parsed.rawText}
              </pre>
              {retryLog.length > 0 ? (
                <div className="space-y-0.5 font-mono text-chat-code">
                  <p className="font-medium text-chat-foreground">
                    {t('components.native-chat.providerFailure.retryLog', 'Retry log')}
                  </p>
                  {retryLog.map((line, index) => (
                    <p key={`${line}:${index}`} className="[overflow-wrap:anywhere]">
                      {line}
                    </p>
                  ))}
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => void copyDiagnostics()}
                className="inline-flex items-center gap-1 rounded-sm text-xs text-chat-foreground transition-colors hover:text-chat-foreground-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Copy aria-hidden="true" className="size-3" />
                {copied
                  ? t('components.native-chat.providerFailure.copied', 'Copied')
                  : t('components.native-chat.providerFailure.copyDiagnostics', 'Copy diagnostics')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
      {continueOffered && onContinue ? (
        <NativeChatInterruptedContinueButton onContinue={onContinue} />
      ) : null}
      {!resolved ? <NativeChatNoticeAuthRecovery block={block} agentName={agentName} /> : null}
    </div>
  )
}
