import { useMemo, type RefObject } from 'react'
import { Activity, Circle, Folder } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { basename } from '@/lib/path'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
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
import { summarizeSessionUsage } from '../../../../../../shared/agent-usage/session-pricing/session-usage-summary'
import { useCustomModelPricing } from '../../../stats/model-pricing/use-custom-model-pricing'
import { NativeChatContextUsageRing } from '../../usage/NativeChatContextUsageRing'
import { useComposerInspectorQuery } from '../../usage/use-composer-inspector-query'
import { SessionUsageCapsulePopover } from '../../usage/SessionUsageCapsulePopover'
import { WorkerDockFooterSlot } from '../../tools/tasks/dock/worker-dock-footer-slot'
import { GitPipelineTrigger } from '../git-pipeline/GitPipelineTrigger'
import { useNativeChatComposerPrewarm } from '../focus/use-native-chat-composer-prewarm'

// Keep the line box untrimmed so descenders and CJK glyphs never clip at the bottom of the footer.
const FOOTER_TEXT = 'min-w-0 overflow-x-clip text-ellipsis text-xs whitespace-nowrap'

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

function useComposerWorkspace({
  terminalTabId,
  paneKey,
  structuredTransport,
  pendingCreationId,
  contextUsage
}: NativeChatComposerWorkspaceProps) {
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
  const workspace = useAppStore(useShallow(selector))
  const remote =
    structuredTransport?.runtime === 'remote' ||
    Boolean(runtimeEnvironmentId) ||
    Boolean(workspace.hostId && workspace.hostId !== 'local')
  const inspectorQuery = useComposerInspectorQuery(
    paneKey,
    terminalTabId,
    workspace.path,
    contextUsage?.windowTokens,
    remote ? null : structuredTransport ? (structuredTransport.usageSession ?? null) : undefined
  )
  return { workspace, inspectorQuery, remote }
}

function NativeChatComposerWorkspaceMetrics({
  terminalTabId,
  paneKey,
  structuredTransport,
  pendingCreationId,
  contextUsage
}: NativeChatComposerWorkspaceProps): React.JSX.Element {
  const t = useTranslate()
  const { workspace, inspectorQuery, remote } = useComposerWorkspace({
    terminalTabId,
    paneKey,
    structuredTransport,
    pendingCreationId,
    contextUsage
  })
  const { hostId, machine, kind, path, branch, head } = workspace
  const usageSession = structuredTransport?.usageSession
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
  const isGitWorkspace = !remote && Boolean(path) && (kind === 'main' || kind === 'worktree')
  const noRecipient = usageSession === null
  const chooseBot = t(
    'components.native-chat.sessionUsage.chooseBot',
    'Select one bot to view its usage and context.'
  )
  const missingContext = noRecipient
    ? chooseBot
    : t(
        'components.native-chat.contextUsage.unavailable',
        'No context window reading has been reported yet.'
      )
  const total = sessionUsage?.turnCount ? formatContextTokenCount(sessionUsage.totalTokens) : '—'
  const usageLabel = t('components.native-chat.sessionUsage.metricLabel', 'Usage {{tokens}}', {
    tokens: total
  })
  const usageTitle = t('components.native-chat.sessionUsage.openDetails', 'Session usage details')
  const missingLabel = t('components.native-chat.contextUsage.noReading', 'Context —')

  return (
    <div
      data-composer-workspace=""
      data-composer-workspace-footer=""
      title={hostName}
      className="@container workspace-bottom-row flex shrink-0 min-w-0 items-center justify-between gap-1 px-2 py-0 text-xs leading-4 text-chat-foreground-faint tabular-nums"
    >
      <div className="flex min-w-0 items-center gap-0.5">
        <WorkerDockFooterSlot />
        {isGitWorkspace && path ? (
          <GitPipelineTrigger key={path} worktreePath={path} branchName={branchName} />
        ) : null}
        {workspaceLabel && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-muted"
                data-project-folder-indicator=""
                size="xs"
                className="min-w-0 max-w-64 shrink justify-start"
                aria-label={t(
                  'components.native-chat.composerWorkspace.copyProjectFolder',
                  'Copy project folder path'
                )}
                aria-description={kindDescription}
                onClick={() => void copyValue(workspaceCopyValue)}
              >
                {kind === 'folder' && <Folder className="size-3.5 shrink-0" aria-hidden="true" />}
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
        <NativeChatSlackMirrorItem />
        <NativeChatAntigravityAuthChip textClassName={FOOTER_TEXT} />
      </div>
      <div
        className="flex shrink-0 items-center gap-0.5"
        key={usageSession?.sessionId ?? terminalTabId}
      >
        {usageSession?.memberName && (
          <span className="hidden max-w-24 truncate @lg:inline">@{usageSession.memberName}</span>
        )}
        <SessionUsageCapsulePopover
          summary={sessionUsage}
          memberName={usageSession?.memberName}
          emptyReason={noRecipient ? chooseBot : undefined}
        >
          <button
            type="button"
            data-composer-turn-telemetry=""
            title={noRecipient ? chooseBot : usageTitle}
            aria-label={`${usageTitle} · ${usageLabel}`}
            onMouseDown={(event) => event.preventDefault()}
            className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 whitespace-nowrap hover:bg-accent hover:text-chat-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11"
          >
            <Activity className="size-3.5" aria-hidden="true" />
            <span className="hidden @sm:inline">{usageLabel}</span>
            <span className="@sm:hidden">{total}</span>
          </button>
        </SessionUsageCapsulePopover>
        {contextUsage ? (
          <NativeChatContextUsageRing usage={contextUsage} compact query={inspectorQuery} />
        ) : (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={missingContext}
                className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 whitespace-nowrap hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Circle className="size-3.5 opacity-60" aria-hidden="true" />
                <span className="hidden @sm:inline">{missingLabel}</span>
                <span className="@sm:hidden">—</span>
              </button>
            </PopoverTrigger>
            <PopoverContent tone="readout" side="top" align="end" className="w-auto max-w-64">
              <p className="p-3 text-xs">{missingContext}</p>
            </PopoverContent>
          </Popover>
        )}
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
  const { inspectorQuery } = useComposerWorkspace({
    terminalTabId,
    paneKey,
    structuredTransport,
    pendingCreationId,
    contextUsage
  })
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
