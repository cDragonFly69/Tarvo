import {
  Bug,
  Folder,
  FolderTree,
  GitBranch,
  GitCompareArrows,
  MessageSquare,
  Terminal,
  TriangleAlert
} from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useScrollEdgeFades } from '@/lib/list-interaction/use-scroll-edge-fades'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import { NATIVE_CHAT_EMPTY_STATE_COPY } from '../../../../../shared/native-chat/native-chat-empty-state'
import type { NativeChatSession } from '../../../../../shared/native-chat/native-chat-types'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'
import { NativeChatDailyHeatmap, type DailyHeatmapPoint } from './NativeChatDailyHeatmap'
import './native-chat-empty-state.css'

/** Who an empty chat introduces in the agent's place, e.g. a bot. */
export type NativeChatPersona = { icon: React.ReactNode; name: string; subtitle: string }

/** Workspace metadata displayed on the empty chat canvas. */
export type NativeChatEmptyWorkspaceContext = {
  name: string
  branch?: string | null
  isFolder?: boolean
}

type StarterAction = {
  id: string
  title: string
  description: string
  prompt: string
  icon: React.ComponentType<{ className?: string }>
}

export function NativeChatEmptyState({
  kind,
  message,
  headline,
  agent,
  persona,
  workspaceContext,
  projectPicker,
  dailyActivity,
  heatmapAnchorDate,
  onSelectStarter,
  retrying = false
}: {
  kind: 'loading' | 'empty' | 'error' | 'not-agent'
  message?: string
  /** The chat's own sentence for the failure, said once: it takes the generic title's place. */
  headline?: string
  agent?: NativeChatSession['agent']
  persona?: NativeChatPersona | null
  workspaceContext?: NativeChatEmptyWorkspaceContext | null
  /** Takes the workspace name's place where the unsent chat can still move to another project. */
  projectPicker?: React.ReactNode
  dailyActivity?: readonly DailyHeatmapPoint[] | null
  heatmapAnchorDate?: Date
  onSelectStarter?: (prompt: string) => void
  /** Structured reads retry automatically; show a loading failure without directing users back to a terminal. */
  retrying?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const {
    ref: scrollRef,
    className: fadeClassName,
    scrollable
  } = useScrollEdgeFades<HTMLDivElement>()
  const shownPersona = kind === 'empty' ? persona : null
  const isAgentEmpty = kind === 'empty' && !shownPersona
  const copy = shownPersona
    ? {
        title: t(
          'components.native-chat.state.empty.title',
          NATIVE_CHAT_EMPTY_STATE_COPY.empty.title,
          {
            value0: shownPersona.name
          }
        ),
        subtitle: shownPersona.subtitle
      }
    : emptyStateCopy(kind, { message, headline }, agent, retrying, t)
  const starters = isAgentEmpty && onSelectStarter ? emptyStateStarters(t) : null
  return (
    <div className="native-chat-empty-state h-full min-h-0 w-full overflow-hidden has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring">
      <div
        ref={scrollRef}
        role={scrollable ? 'region' : undefined}
        aria-label={scrollable ? copy.title : undefined}
        tabIndex={scrollable ? 0 : -1}
        className={cn(
          'scrollbar-sleek relative z-10 flex h-full min-h-0 w-full flex-col justify-center-safe overflow-y-auto focus-visible:outline-none',
          fadeClassName
        )}
      >
        <div className="native-chat-empty-state-content mx-auto flex w-full max-w-xl shrink-0 flex-col items-center gap-6 px-5 py-6 text-center">
          <div className="relative flex w-full flex-col items-center gap-2">
            {kind === 'empty' && (
              <div aria-hidden="true" className="native-chat-empty-backdrop-grid" />
            )}
            <div className="native-chat-empty-state-icon empty:hidden">
              {shownPersona ? (
                shownPersona.icon
              ) : kind === 'error' ? (
                <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                  <TriangleAlert className="size-6" />
                </div>
              ) : kind === 'empty' && agent && agent !== 'unknown' ? (
                <div className="native-chat-empty-emblem flex size-12 items-center justify-center rounded-xl text-chat-foreground-strong">
                  <AgentIcon agent={agent as TerminalAgent} size={26} />
                </div>
              ) : (
                <div className="flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <MessageSquare className="size-6" />
                </div>
              )}
            </div>
            <div className="flex max-w-full flex-col items-center gap-1 wrap-anywhere">
              <p className="text-sm font-semibold text-chat-foreground-strong">{copy.title}</p>
              {copy.subtitle && !(isAgentEmpty && workspaceContext) ? (
                <p className="max-w-md text-balance text-xs text-chat-foreground-faint">
                  {copy.subtitle}
                </p>
              ) : null}
            </div>
            {isAgentEmpty && workspaceContext ? (
              <div
                data-empty-workspace-context=""
                className="inline-flex max-w-full items-center gap-1.5 font-mono text-2xs text-chat-foreground-faint"
              >
                {projectPicker ?? (
                  <>
                    <Folder aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className="truncate" title={workspaceContext.name}>
                      {workspaceContext.name}
                    </span>
                  </>
                )}
                {!workspaceContext.isFolder && workspaceContext.branch ? (
                  <>
                    <span aria-hidden="true" className="mx-1 h-3 w-px shrink-0 bg-border" />
                    <GitBranch aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className="truncate" title={workspaceContext.branch}>
                      {workspaceContext.branch}
                    </span>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          {starters && onSelectStarter ? (
            <div data-empty-starters="" className="native-chat-empty-starters w-full text-left">
              {starters.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-empty-starter-id={item.id}
                    onClick={() => onSelectStarter(item.prompt)}
                    className="native-chat-empty-starter-card flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left text-card-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-colors"
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium">{item.title}</span>
                      <span className="native-chat-empty-description mt-0.5 block text-2xs font-normal text-muted-foreground">
                        {item.description}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : null}
          {isAgentEmpty && dailyActivity?.length ? (
            <NativeChatDailyHeatmap points={dailyActivity} anchorDate={heatmapAnchorDate} />
          ) : null}
        </div>
      </div>
    </div>
  )
}

function emptyStateStarters(t: Translate): readonly StarterAction[] {
  return [
    {
      id: 'explore-repo',
      title: t('components.native-chat.state.empty.starters.exploreTitle', 'Map this workspace'),
      description: t(
        'components.native-chat.state.empty.starters.exploreDesc',
        'Summarize key folders, modules, and entry points'
      ),
      prompt: t(
        'components.native-chat.state.empty.starters.explorePrompt',
        'Help me map out the directory structure and key entry points in this workspace.'
      ),
      icon: FolderTree
    },
    {
      id: 'review-changes',
      title: t('components.native-chat.state.empty.starters.reviewTitle', 'Review current changes'),
      description: t(
        'components.native-chat.state.empty.starters.reviewDesc',
        'Inspect uncommitted edits for bugs or edge cases'
      ),
      prompt: t(
        'components.native-chat.state.empty.starters.reviewPrompt',
        'Review my uncommitted changes on the current branch and highlight any risks or edge cases.'
      ),
      icon: GitCompareArrows
    },
    {
      id: 'debug-issue',
      title: t('components.native-chat.state.empty.starters.debugTitle', 'Diagnose and fix a bug'),
      description: t(
        'components.native-chat.state.empty.starters.debugDesc',
        'Trace root cause from logs or symptoms and patch it'
      ),
      prompt: t(
        'components.native-chat.state.empty.starters.debugPrompt',
        'Help me diagnose and fix this issue: '
      ),
      icon: Bug
    },
    {
      id: 'explain-code',
      title: t(
        'components.native-chat.state.empty.starters.explainTitle',
        'Explain code or output'
      ),
      description: t(
        'components.native-chat.state.empty.starters.explainDesc',
        'Break down complex logic, stack traces, or logs'
      ),
      prompt: t(
        'components.native-chat.state.empty.starters.explainPrompt',
        'Explain how this code or output works: '
      ),
      icon: Terminal
    }
  ]
}

function emptyStateCopy(
  kind: 'loading' | 'empty' | 'error' | 'not-agent',
  words: { message?: string; headline?: string },
  agent?: NativeChatSession['agent'],
  retrying = false,
  t: Translate = translate
): { title: string; subtitle: string | null } {
  switch (kind) {
    case 'loading':
      return {
        title: t(
          'components.native-chat.state.loading.title',
          NATIVE_CHAT_EMPTY_STATE_COPY.loading.title
        ),
        subtitle: t(
          'components.native-chat.state.loading.subtitle',
          NATIVE_CHAT_EMPTY_STATE_COPY.loading.subtitle
        )
      }
    case 'error': {
      if (words.headline) {
        return { title: words.headline, subtitle: null }
      }
      return {
        title: t(
          'components.native-chat.state.error.title',
          NATIVE_CHAT_EMPTY_STATE_COPY.error.title
        ),
        subtitle: retrying
          ? null
          : (words.message ??
            t(
              'components.native-chat.state.error.subtitle',
              NATIVE_CHAT_EMPTY_STATE_COPY.error.subtitle
            ))
      }
    }
    case 'not-agent':
      return {
        title: t(
          'components.native-chat.state.notAgent.title',
          NATIVE_CHAT_EMPTY_STATE_COPY.notAgent.title
        ),
        subtitle: t(
          'components.native-chat.state.notAgent.subtitle',
          NATIVE_CHAT_EMPTY_STATE_COPY.notAgent.subtitle
        )
      }
    case 'empty': {
      const agentName = agent ? formatAgentTypeLabel(agent) : 'the agent'
      return {
        title: t(
          'components.native-chat.state.empty.title',
          NATIVE_CHAT_EMPTY_STATE_COPY.empty.title,
          { value0: agentName }
        ),
        subtitle: t(
          'components.native-chat.state.empty.subtitle',
          NATIVE_CHAT_EMPTY_STATE_COPY.empty.subtitle,
          { value0: agentName }
        )
      }
    }
  }
}
