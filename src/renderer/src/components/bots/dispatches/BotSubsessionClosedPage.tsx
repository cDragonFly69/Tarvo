import { ArrowLeft, CircleCheck, CircleStop, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { BotReturnOrigin } from './bot-dispatch-navigation'
import { BotSubsessionUnifiedHeaderView } from './BotSubsessionUnifiedHeader'
import { formatContextTokenCount } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { Bot } from '../../../../../shared/bot-types'
import type { SubsessionClosedOutcome, SubsessionUsageSummary } from './subsession-closed-model'

export type BotSubsessionClosedPageProps = {
  bot: Bot
  origin: BotReturnOrigin | null
  outcome: SubsessionClosedOutcome
  taskTitle: string | null
  executorLabel: string | null
  workspaceLabel: string | null
  elapsedLabel: string | null
  commitSha: string | null
  usage: SubsessionUsageSummary | null
  nowMs?: number
  onReturn: () => void
  onReopen: () => void
  onCloseTab: () => void
  onDetail?: () => void
}

const OUTCOME_COPY: Record<
  SubsessionClosedOutcome,
  {
    icon: LucideIcon
    iconClassName: string
    titleKey: string
    titleFallback: string
    descriptionKey: string
    descriptionFallback: string
    statusKey: string
    statusFallback: string
  }
> = {
  completed: {
    icon: CircleCheck,
    iconClassName: 'bg-status-success-background text-status-success',
    titleKey: 'bots.dispatches.closed.titleCompleted',
    titleFallback: 'Subsession completed and archived',
    descriptionKey: 'bots.dispatches.closed.descCompleted',
    descriptionFallback:
      'The result was reported to the bot. It was closed automatically to free resources.',
    statusKey: 'bots.dispatches.closed.statusCompleted',
    statusFallback: 'Completed'
  },
  stopped: {
    icon: CircleStop,
    iconClassName: 'bg-muted text-muted-foreground',
    titleKey: 'bots.dispatches.closed.titleStopped',
    titleFallback: 'Subsession stopped and closed',
    descriptionKey: 'bots.dispatches.closed.descStopped',
    descriptionFallback: 'The transcript and workspace changes are still kept.',
    statusKey: 'bots.dispatches.closed.statusStopped',
    statusFallback: 'Stopped'
  },
  failed: {
    icon: TriangleAlert,
    iconClassName: 'bg-destructive/10 text-destructive',
    titleKey: 'bots.dispatches.closed.titleFailed',
    titleFallback: 'Subsession ended with an error and was closed',
    descriptionKey: 'bots.dispatches.closed.descFailed',
    descriptionFallback: 'The error details were synced to the bot and the item card on the right.',
    statusKey: 'bots.dispatches.closed.statusFailed',
    statusFallback: 'Failed'
  }
}

function MetaRow({
  label,
  children,
  kind
}: {
  label: string
  children: React.ReactNode
  kind: 'task' | 'executor' | 'workspace' | 'status' | 'usage'
}): React.JSX.Element {
  return (
    <div data-bot-subsession-meta={kind} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
      <dt className="whitespace-nowrap text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

export function BotSubsessionClosedPage({
  bot,
  origin,
  outcome,
  taskTitle,
  executorLabel,
  workspaceLabel,
  elapsedLabel,
  commitSha,
  usage,
  nowMs = 0,
  onReturn,
  onReopen,
  onCloseTab,
  onDetail
}: BotSubsessionClosedPageProps): React.JSX.Element {
  const t = useTranslate()
  const copy = OUTCOME_COPY[outcome]
  const Icon = copy.icon
  const headerOrigin: BotReturnOrigin = origin ?? {
    botId: bot.id,
    botHostId: bot.hostId,
    botName: bot.name,
    subsessionWorktreeId: '',
    ...(taskTitle ? { title: taskTitle } : {})
  }
  const tLabel = t('bots.dispatches.closed.metaTask', 'Task')
  const statusText = t(copy.statusKey, copy.statusFallback)
  const usageText = usage
    ? usage.cacheHitPercent !== null
      ? t(
          'bots.dispatches.closed.usageTotalWithCache',
          'Total {{total}} tok · Cache hit {{percent}}%',
          { total: formatContextTokenCount(usage.totalTokens), percent: usage.cacheHitPercent }
        )
      : t('bots.dispatches.closed.usageTotal', 'Total {{total}} tok', {
          total: formatContextTokenCount(usage.totalTokens)
        })
    : null
  const usageDetails = usage
    ? [
        usage.inputTokens > 0
          ? t('bots.dispatches.closed.usageInput', 'Input {{value}} tok', {
              value: formatContextTokenCount(usage.inputTokens)
            })
          : null,
        usage.cacheReadTokens > 0
          ? t('bots.dispatches.closed.usageCacheRead', 'Cache read {{value}} tok', {
              value: formatContextTokenCount(usage.cacheReadTokens)
            })
          : null,
        usage.cacheCreationTokens > 0
          ? t('bots.dispatches.closed.usageCacheWrite', 'Cache write {{value}} tok', {
              value: formatContextTokenCount(usage.cacheCreationTokens)
            })
          : null,
        usage.outputTokens > 0
          ? t('bots.dispatches.closed.usageOutput', 'Output {{value}} tok', {
              value: formatContextTokenCount(usage.outputTokens)
            })
          : null
      ].filter((part): part is string => Boolean(part))
    : []
  return (
    <div
      data-bot-subsession-closed={outcome}
      className="native-chat-appearance flex h-full min-h-0 w-full min-w-0 flex-col bg-chat-canvas text-foreground"
    >
      <BotSubsessionUnifiedHeaderView
        bot={bot}
        origin={headerOrigin}
        state={null}
        closedOutcome={outcome}
        nowMs={nowMs}
        onKeepOpen={() => {}}
        onReturn={onReturn}
        {...(onDetail ? { onDetail } : {})}
        actions={null}
      />
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto scrollbar-sleek px-4 py-8">
        <section
          data-bot-subsession-closed-card=""
          aria-labelledby={`subsession-closed-title-${outcome}`}
          className="flex w-full max-w-[420px] flex-col gap-5 rounded-xl border border-border/60 bg-card p-5 text-card-foreground shadow-xs"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={`mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full ${copy.iconClassName}`}
            >
              <Icon className="size-5" />
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h2
                id={`subsession-closed-title-${outcome}`}
                data-bot-subsession-closed-title=""
                className="text-sm font-semibold leading-5 text-foreground"
              >
                {t(copy.titleKey, copy.titleFallback)}
              </h2>
              <p className="text-xs leading-5 text-muted-foreground">
                {t(copy.descriptionKey, copy.descriptionFallback)}
              </p>
            </div>
          </div>

          <dl
            data-bot-subsession-meta-box=""
            className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/35 px-3 py-2.5 text-xs"
          >
            {taskTitle ? (
              <MetaRow label={tLabel} kind="task">
                <span className="block truncate" title={taskTitle}>
                  {taskTitle}
                </span>
              </MetaRow>
            ) : null}
            {executorLabel ? (
              <MetaRow label={t('bots.dispatches.closed.metaExecutor', 'Executor')} kind="executor">
                <span className="block truncate" title={executorLabel}>
                  {executorLabel}
                </span>
              </MetaRow>
            ) : null}
            {workspaceLabel ? (
              <MetaRow
                label={t('bots.dispatches.closed.metaWorkspace', 'Workspace')}
                kind="workspace"
              >
                <span className="block truncate font-mono text-2xs" title={workspaceLabel}>
                  {workspaceLabel}
                </span>
              </MetaRow>
            ) : null}
            <MetaRow label={t('bots.dispatches.closed.metaStatus', 'Status')} kind="status">
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>{statusText}</span>
                {elapsedLabel ? (
                  <span className="text-muted-foreground">
                    ·{' '}
                    {t('bots.dispatches.closed.elapsed', 'Elapsed {{duration}}', {
                      duration: elapsedLabel
                    })}
                  </span>
                ) : null}
                {commitSha ? (
                  <span className="font-mono text-2xs text-muted-foreground">· {commitSha}</span>
                ) : null}
              </span>
            </MetaRow>
            {usage && usageText ? (
              <MetaRow label={t('bots.dispatches.closed.metaUsage', 'Usage & cache')} kind="usage">
                <span data-bot-subsession-usage="" className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate tabular-nums" title={usageText}>
                    {usageText}
                  </span>
                  {usageDetails.length > 0 ? (
                    <span className="text-2xs leading-4 tabular-nums text-muted-foreground">
                      {usageDetails.join(' · ')}
                    </span>
                  ) : null}
                </span>
              </MetaRow>
            ) : null}
          </dl>

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              data-bot-subsession-closed-action="return"
              className="w-full"
              onClick={onReturn}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t('bots.dispatches.closed.actionReturn', 'Back to {{name}}', { name: bot.name })}
            </Button>
            <Button
              type="button"
              variant="outline"
              data-bot-subsession-closed-action="reopen"
              className="w-full"
              onClick={onReopen}
            >
              {t('bots.dispatches.closed.actionReopen', 'View transcript / Reopen session')}
            </Button>
            <Button
              type="button"
              variant="link-muted"
              size="sm"
              data-bot-subsession-closed-action="close-tab"
              className="self-center"
              onClick={onCloseTab}
            >
              {t('bots.dispatches.closed.actionCloseTab', 'Close tab')}
            </Button>
          </div>
        </section>
      </div>
    </div>
  )
}
