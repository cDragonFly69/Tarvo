import { useMemo, type RefObject } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { basename } from '@/lib/path'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { usePublishedMachineName } from '@/components/machine-identity/use-published-machine-name'
import { getWorktreeGitIdentityDisplay } from '../../../../../../shared/worktree/row-display/git-identity-display'
import {
  createNativeChatComposerWorkspaceSelector,
  type NativeChatComposerWorkspaceTarget
} from './native-chat-composer-workspace'
import { NativeChatSlackMirrorItem } from '../../slack-mirror/NativeChatSlackMirrorItem'
import { NativeChatAntigravityAuthChip } from '../../antigravity-auth/NativeChatAntigravityAuthChip'
import { formatContextTokenCount } from '../../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { NativeChatContextUsageSummary } from '../../../../../../shared/native-chat/native-chat-context-usage-summary'
import {
  summarizeSessionUsage,
  type SessionUsageSummary
} from '../../../../../../shared/agent-usage/session-pricing/session-usage-summary'
import { useCustomModelPricing } from '../../../stats/model-pricing/use-custom-model-pricing'
import type { NativeChatTurnTelemetry } from '../../usage/native-chat-turn-telemetry'
import { NativeChatContextUsageRing } from '../../usage/NativeChatContextUsageRing'
import { useComposerInspectorQuery } from '../../usage/use-composer-inspector-query'
import { SessionUsageCapsulePopover } from '../../usage/SessionUsageCapsulePopover'
import { WorkerDockFooterSlot } from '../../tools/tasks/dock/worker-dock-footer-slot'
import { GitPipelineTrigger } from '../git-pipeline/GitPipelineTrigger'
import { useNativeChatComposerPrewarm } from '../focus/use-native-chat-composer-prewarm'

// Keep the line box untrimmed so descenders and CJK glyphs never clip at the bottom of the footer.
const FOOTER_TEXT = 'min-w-0 overflow-x-clip text-ellipsis text-2xs whitespace-nowrap'

type NativeChatComposerWorkspaceProps = {
  terminalTabId: string
  paneKey?: string
  pendingCreationId?: string
  structuredTransport?: NativeChatComposerWorkspaceTarget
  composerRootRef?: RefObject<HTMLElement | null>
  contextUsage?: NativeChatContextUsageSummary | null
  /** Render only the context ring in the footer (edit and launch prompt modes). */
  ring?: boolean
}

export function NativeChatComposerWorkspace(
  props: NativeChatComposerWorkspaceProps
): React.JSX.Element | null {
  useNativeChatComposerPrewarm(
    props.structuredTransport,
    !props.ring && props.structuredTransport?.prewarmEnabled !== false,
    props.composerRootRef
  )
  return props.ring ? (
    <NativeChatComposerContextUsageFooter
      contextUsage={props.contextUsage}
      terminalTabId={props.terminalTabId}
      paneKey={props.paneKey}
      structuredTransport={props.structuredTransport}
      pendingCreationId={props.pendingCreationId}
    />
  ) : (
    <NativeChatComposerWorkspaceMetrics {...props} />
  )
}

function NativeChatComposerWorkspaceMetrics({
  terminalTabId,
  paneKey,
  structuredTransport,
  pendingCreationId,
  contextUsage
}: NativeChatComposerWorkspaceProps): React.JSX.Element {
  const t = useTranslate()
  const { worktreeId, runtimeEnvironmentId } = structuredTransport ?? {}
  const creationId = pendingCreationId ?? structuredTransport?.pendingCreationId
  const hasTransport = structuredTransport !== undefined
  const selector = useMemo(
    () =>
      createNativeChatComposerWorkspaceSelector(
        terminalTabId,
        hasTransport
          ? { worktreeId, runtimeEnvironmentId: runtimeEnvironmentId ?? null }
          : undefined,
        creationId
      ),
    [terminalTabId, worktreeId, runtimeEnvironmentId, hasTransport, creationId]
  )
  const { hostId, machine, kind, path, branch, head } = useAppStore(useShallow(selector))
  const telemetry = structuredTransport?.turnTelemetry
  const inspectorQuery = useComposerInspectorQuery(
    paneKey,
    terminalTabId,
    path,
    contextUsage?.windowTokens,
    {
      agent: structuredTransport?.agent,
      sessionId: structuredTransport?.sessionId,
      providerSessionId: structuredTransport?.providerSessionId,
      transcriptPath: structuredTransport?.transcriptPath,
      modelLabel: structuredTransport?.modelLabel,
      liveUsedTokens: contextUsage?.usedTokens,
      liveCacheReadTokens: telemetry?.cacheReadTokens,
      liveCacheHitPercent: telemetry?.cacheHitPercent,
      liveOutputTokens: telemetry?.outputTokens,
      liveDurationMs: telemetry?.durationMs
    }
  )

  const publishedMachine = usePublishedMachineName(machine ?? '')
  const hostName =
    publishedMachine ??
    (machine && machine.trim().length > 0 ? machine : undefined) ??
    (hostId && hostId !== 'local' ? hostId : undefined)
  const hostTitle = hostName
    ? t('components.native-chat.composerWorkspace.hostTitle', 'Host: {{host}}', {
        host: hostName
      })
    : undefined

  const identity = getWorktreeGitIdentityDisplay({ branch, head })
  const branchName = identity?.kind === 'branch' ? identity.branchName : undefined
  const detachedLabel =
    identity?.kind === 'detached'
      ? t(
          'components.native-chat.composerWorkspace.detachedCommit',
          'Commit {{head}} (not a branch)',
          {
            head: identity.shortHead
          }
        )
      : undefined
  const kindDescription =
    kind === 'folder'
      ? undefined
      : kind === 'main'
        ? t('components.native-chat.composerWorkspace.mainCheckout', 'Main checkout')
        : t('components.native-chat.composerWorkspace.worktree', 'Worktree')
  const copyValue = async (value: string | undefined): Promise<void> => {
    if (!value) {
      return
    }
    try {
      await window.api.ui.writeClipboardText(value)
      toast.success(t('components.native-chat.copyMessage.copied', 'Copied'))
    } catch {
      toast.error(t('components.native-chat.composerWorkspace.copyFailed', 'Failed to copy'))
    }
  }
  const projectFolderName = path ? basename(path) || path : undefined
  const workspaceLabel = branchName ?? detachedLabel ?? projectFolderName
  const workspaceLocation = path || projectFolderName
  const workspaceCopyValue =
    path ||
    (identity?.kind === 'branch'
      ? identity.branchName
      : identity?.kind === 'detached'
        ? (head ?? identity.shortHead)
        : undefined)
  const journalItems = structuredTransport?.journalItems
  const customPricing = useCustomModelPricing()
  const sessionUsage = useMemo(
    () => (journalItems ? summarizeSessionUsage(journalItems, customPricing) : null),
    [journalItems, customPricing]
  )
  const isGitWorkspace = Boolean(path) && (kind === 'main' || kind === 'worktree')
  const showCache = Boolean(
    telemetry && (telemetry.cacheReadTokens > 0 || telemetry.cacheHitPercent !== null)
  )
  const showSessionCapsule = showCache || Boolean(sessionUsage && sessionUsage.turnCount > 0)

  return (
    <div
      data-composer-workspace=""
      data-composer-workspace-footer=""
      title={hostName}
      className="@container workspace-bottom-row flex shrink-0 min-w-0 items-center justify-center px-3 py-0 text-2xs leading-4 text-chat-foreground-faint"
    >
      <div className="flex min-w-0 max-w-full items-center justify-center gap-1.5">
        <WorkerDockFooterSlot />
        {isGitWorkspace && path ? (
          <GitPipelineTrigger worktreePath={path} branchName={branchName} />
        ) : null}
        {workspaceLabel && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                data-project-folder-indicator=""
                size="xs"
                className={`h-6 min-w-0 max-w-64 justify-start px-1 font-mono text-chat-foreground-faint hover:text-chat-foreground ${workspaceLabel.length > 16 ? 'shrink' : 'shrink-0'}`}
                aria-label={t(
                  'components.native-chat.composerWorkspace.copyProjectFolder',
                  'Copy project folder path'
                )}
                aria-description={kindDescription}
                onClick={() => void copyValue(workspaceCopyValue)}
              >
                <span className={FOOTER_TEXT}>{workspaceLabel}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {workspaceLocation ? (
                <span className="block font-mono">{workspaceLocation}</span>
              ) : null}
              {branchName ? (
                <span className="mt-0.5 block font-mono opacity-80">{branchName}</span>
              ) : identity?.kind === 'detached' ? (
                <span className="mt-0.5 block opacity-80">{identity.tooltip}</span>
              ) : null}
              {hostTitle ? <span className="mt-0.5 block opacity-80">{hostTitle}</span> : null}
            </TooltipContent>
          </Tooltip>
        )}
        {workspaceLabel && (showSessionCapsule || contextUsage) ? (
          <span aria-hidden="true" className="shrink-0 text-chat-foreground-faint/60">
            ·
          </span>
        ) : null}
        {showSessionCapsule ? (
          <TurnTelemetryFooter telemetry={telemetry ?? null} sessionUsage={sessionUsage} />
        ) : null}
        {showSessionCapsule && contextUsage ? (
          <span aria-hidden="true" className="shrink-0 text-chat-foreground-faint/60">
            ·
          </span>
        ) : null}
        {contextUsage ? (
          <NativeChatContextUsageRing usage={contextUsage} compact query={inspectorQuery} />
        ) : null}
        <NativeChatSlackMirrorItem />
        <NativeChatAntigravityAuthChip textClassName={FOOTER_TEXT} />
      </div>
    </div>
  )
}

export function NativeChatComposerContextUsageFooter({
  contextUsage,
  terminalTabId = '',
  paneKey,
  structuredTransport,
  pendingCreationId
}: {
  contextUsage?: NativeChatContextUsageSummary | null
  terminalTabId?: string
  paneKey?: string
  structuredTransport?: NativeChatComposerWorkspaceTarget
  pendingCreationId?: string
}): React.JSX.Element | null {
  const { worktreeId, runtimeEnvironmentId } = structuredTransport ?? {}
  const creationId = pendingCreationId ?? structuredTransport?.pendingCreationId
  const hasTransport = structuredTransport !== undefined
  const selector = useMemo(
    () =>
      createNativeChatComposerWorkspaceSelector(
        terminalTabId,
        hasTransport
          ? { worktreeId, runtimeEnvironmentId: runtimeEnvironmentId ?? null }
          : undefined,
        creationId
      ),
    [terminalTabId, worktreeId, runtimeEnvironmentId, hasTransport, creationId]
  )
  const { path } = useAppStore(useShallow(selector))
  const telemetry = structuredTransport?.turnTelemetry
  const inspectorQuery = useComposerInspectorQuery(
    paneKey,
    terminalTabId,
    path,
    contextUsage?.windowTokens,
    {
      agent: structuredTransport?.agent,
      sessionId: structuredTransport?.sessionId,
      providerSessionId: structuredTransport?.providerSessionId,
      transcriptPath: structuredTransport?.transcriptPath,
      modelLabel: structuredTransport?.modelLabel,
      liveUsedTokens: contextUsage?.usedTokens,
      liveCacheReadTokens: telemetry?.cacheReadTokens,
      liveCacheHitPercent: telemetry?.cacheHitPercent,
      liveOutputTokens: telemetry?.outputTokens,
      liveDurationMs: telemetry?.durationMs
    }
  )
  if (!contextUsage) {
    return null
  }
  return (
    <div
      data-composer-context-footer=""
      className="mt-1.5 flex min-h-5.5 shrink-0 min-w-0 items-center justify-center px-3 leading-none text-chat-foreground-faint"
    >
      <NativeChatContextUsageRing usage={contextUsage} query={inspectorQuery} />
    </div>
  )
}

function TurnTelemetryFooter({
  telemetry,
  sessionUsage
}: {
  telemetry: NativeChatTurnTelemetry | null
  sessionUsage: SessionUsageSummary | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const showCache = Boolean(
    telemetry && (telemetry.cacheReadTokens > 0 || telemetry.cacheHitPercent !== null)
  )
  const hasSessionTurns = Boolean(sessionUsage && sessionUsage.turnCount > 0)
  if (!showCache && !hasSessionTurns) {
    return null
  }
  const cacheText = telemetry ? formatContextTokenCount(telemetry.cacheReadTokens) : '0'
  const speedText =
    telemetry && telemetry.tokensPerSecond !== null
      ? telemetry.tokensPerSecond >= 100
        ? Math.round(telemetry.tokensPerSecond).toString()
        : telemetry.tokensPerSecond.toFixed(1)
      : null
  const tooltipParts: string[] = []
  if (showCache && telemetry) {
    tooltipParts.push(
      telemetry.cacheHitPercent !== null
        ? t(
            'components.native-chat.composerWorkspace.cacheTooltipWithPercent',
            'Cache read: {{tokens}} ({{percent}}%)',
            { tokens: cacheText, percent: telemetry.cacheHitPercent }
          )
        : t('components.native-chat.composerWorkspace.cacheTooltip', 'Cache read: {{tokens}}', {
            tokens: cacheText
          })
    )
    if (speedText && telemetry.tokensPerSecond !== null) {
      tooltipParts.push(
        telemetry.durationMs !== null
          ? t(
              'components.native-chat.composerWorkspace.speedTooltip',
              'Output: {{output}} tok in {{seconds}}s ({{speed}} tok/s)',
              {
                output: formatContextTokenCount(telemetry.outputTokens),
                seconds: (telemetry.durationMs / 1000).toFixed(1),
                speed: speedText
              }
            )
          : `${speedText} tok/s`
      )
    }
  } else if (sessionUsage) {
    tooltipParts.push(
      t('components.native-chat.sessionUsage.totalTok', '{{tokens}} tok', {
        tokens: formatContextTokenCount(sessionUsage.totalTokens)
      })
    )
  }
  const compactLabel =
    showCache && telemetry
      ? telemetry.cacheHitPercent !== null
        ? t('components.native-chat.composerWorkspace.cacheHitShort', 'Cache {{percent}}%', {
            percent: telemetry.cacheHitPercent
          })
        : t('components.native-chat.composerWorkspace.cacheShort', 'Cache {{tokens}}', {
            tokens: cacheText
          })
      : t('components.native-chat.sessionUsage.totalTok', '{{tokens}} tok', {
          tokens: formatContextTokenCount(sessionUsage?.totalTokens ?? 0)
        })
  const tooltip = tooltipParts.join(' · ')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex shrink-0">
          <SessionUsageCapsulePopover summary={sessionUsage} fallbackTelemetry={telemetry}>
            <button
              type="button"
              data-composer-turn-telemetry=""
              title={tooltip}
              aria-label={t(
                'components.native-chat.sessionUsage.openDetails',
                'Session usage details'
              )}
              onMouseDown={(event) => event.preventDefault()}
              className="inline-flex h-6 shrink-0 items-center rounded-md px-1 font-mono tabular-nums text-chat-foreground-faint transition-colors hover:bg-accent/60 hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className={FOOTER_TEXT}>{compactLabel}</span>
            </button>
          </SessionUsageCapsulePopover>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}
