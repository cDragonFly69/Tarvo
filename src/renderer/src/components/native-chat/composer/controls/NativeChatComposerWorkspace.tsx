import { useMemo } from 'react'
import { Database, Folder, Server, Zap } from 'lucide-react'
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
import type { NativeChatTurnTelemetry } from '../../usage/native-chat-turn-telemetry'
import { NativeChatContextUsageRing } from '../../usage/NativeChatContextUsageRing'

// Keep the line box untrimmed so descenders and CJK glyphs never clip at the bottom of the footer.
const FOOTER_TEXT = 'min-w-0 overflow-x-clip text-ellipsis text-2xs whitespace-nowrap'

type NativeChatComposerWorkspaceProps = {
  terminalTabId: string
  pendingCreationId?: string
  structuredTransport?: NativeChatComposerWorkspaceTarget
  isWorking?: boolean
  contextUsage?: NativeChatContextUsageSummary | null
  /** Render only the context ring in the footer (edit and launch prompt modes). */
  ring?: boolean
}

export function NativeChatComposerWorkspace(
  props: NativeChatComposerWorkspaceProps
): React.JSX.Element | null {
  return props.ring ? (
    <NativeChatComposerContextUsageFooter contextUsage={props.contextUsage} />
  ) : (
    <NativeChatComposerWorkspaceMetrics {...props} />
  )
}

function NativeChatComposerWorkspaceMetrics({
  terminalTabId,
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

  const identity = getWorktreeGitIdentityDisplay({ branch, head })
  const branchName = identity?.kind === 'branch' ? identity.branchName : undefined
  const identityLabel =
    identity?.kind === 'branch'
      ? identity.branchName
      : identity
        ? t(
            'components.native-chat.composerWorkspace.detachedCommit',
            'Commit {{head}} (not a branch)',
            { head: identity.shortHead }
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
  const workspaceLabel = projectFolderName ?? identityLabel
  const workspaceLocation = path ?? projectFolderName
  const workspaceTitle =
    identity?.kind === 'branch'
      ? [workspaceLocation, identity.branchName].filter(Boolean).join(' · ')
      : identity
        ? [workspaceLocation, identity.tooltip].filter(Boolean).join(' · ')
        : workspaceLocation

  return (
    <div
      data-composer-workspace=""
      data-composer-workspace-footer=""
      className="@container workspace-bottom-row flex shrink-0 min-w-0 items-center justify-center px-3 py-0 text-2xs leading-4 text-chat-foreground-faint"
    >
      <div className="flex min-w-0 max-w-full items-center justify-center gap-1">
        {hostId && (
          <span
            data-composer-machine=""
            className="flex h-6 min-w-0 shrink items-center gap-1 rounded-md px-1.5"
          >
            <Server className="size-3 shrink-0 opacity-70" aria-hidden />
            {hostId === 'local' ? (
              <LocalMachineName name={machine ?? ''} />
            ) : (
              <span className={FOOTER_TEXT} title={machine}>
                {machine}
              </span>
            )}
          </span>
        )}
        {workspaceLabel && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                data-project-folder-indicator=""
                size="xs"
                className={`h-6 min-w-0 max-w-64 justify-start ${workspaceLabel.length > 16 ? 'shrink' : 'shrink-0'}`}
                title={workspaceTitle}
                aria-label={t(
                  'components.native-chat.composerWorkspace.copyProjectFolder',
                  'Copy project folder path'
                )}
                aria-description={kindDescription}
                onClick={() => void copyValue(path ?? identityLabel)}
              >
                <Folder className="size-3 shrink-0 opacity-70" aria-hidden />
                <span className={`${FOOTER_TEXT} font-mono`}>{workspaceLabel}</span>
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
            </TooltipContent>
          </Tooltip>
        )}
        <NativeChatSlackMirrorItem />
        <span className="flex min-w-0 shrink-0 items-center gap-1.5 empty:hidden">
          {structuredTransport?.turnTelemetry ? (
            <TurnTelemetryFooter telemetry={structuredTransport.turnTelemetry} />
          ) : null}
          <NativeChatAntigravityAuthChip textClassName={FOOTER_TEXT} />
          {contextUsage ? <NativeChatContextUsageRing usage={contextUsage} compact /> : null}
        </span>
      </div>
    </div>
  )
}

export function NativeChatComposerContextUsageFooter({
  contextUsage
}: {
  contextUsage?: NativeChatContextUsageSummary | null
}): React.JSX.Element | null {
  if (!contextUsage) {
    return null
  }
  return (
    <div
      data-composer-context-footer=""
      className="mt-1.5 flex min-h-5.5 shrink-0 min-w-0 items-center justify-center px-3 leading-none text-chat-foreground-faint"
    >
      <NativeChatContextUsageRing usage={contextUsage} />
    </div>
  )
}

function TurnTelemetryFooter({
  telemetry
}: {
  telemetry: NativeChatTurnTelemetry
}): React.JSX.Element | null {
  const t = useTranslate()
  const showCache = telemetry.cacheReadTokens > 0
  const showSpeed = telemetry.tokensPerSecond !== null
  if (!showCache && !showSpeed) {
    return null
  }
  const cacheText = formatContextTokenCount(telemetry.cacheReadTokens)
  const speedText =
    telemetry.tokensPerSecond !== null
      ? telemetry.tokensPerSecond >= 100
        ? Math.round(telemetry.tokensPerSecond).toString()
        : telemetry.tokensPerSecond.toFixed(1)
      : null
  const tooltipParts: string[] = []
  if (showCache) {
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
  }
  if (showSpeed && speedText && telemetry.durationMs !== null) {
    tooltipParts.push(
      t(
        'components.native-chat.composerWorkspace.speedTooltip',
        'Output: {{output}} tok in {{seconds}}s ({{speed}} tok/s)',
        {
          output: formatContextTokenCount(telemetry.outputTokens),
          seconds: (telemetry.durationMs / 1000).toFixed(1),
          speed: speedText
        }
      )
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-composer-turn-telemetry=""
          className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 font-mono tabular-nums text-chat-foreground-faint transition-colors hover:bg-accent/60 hover:text-chat-foreground"
        >
          {showCache ? (
            <span className="hidden items-center gap-1 @sm:inline-flex">
              <Database className="size-3 shrink-0 opacity-70" aria-hidden />
              <span className={FOOTER_TEXT}>
                {t('components.native-chat.composerWorkspace.cacheShort', 'Cache {{tokens}}', {
                  tokens: cacheText
                })}
                {telemetry.cacheHitPercent !== null ? ` (${telemetry.cacheHitPercent}%)` : ''}
              </span>
            </span>
          ) : null}
          {showSpeed && speedText ? (
            <span className="inline-flex items-center gap-1">
              <Zap className="size-3 shrink-0 opacity-70" aria-hidden />
              <span className={FOOTER_TEXT}>{speedText} tok/s</span>
            </span>
          ) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {tooltipParts.join(' · ')}
      </TooltipContent>
    </Tooltip>
  )
}

function LocalMachineName({ name }: { name: string }): React.JSX.Element {
  const published = usePublishedMachineName(name)
  return (
    <span className={FOOTER_TEXT} title={published ?? undefined}>
      {published}
    </span>
  )
}
