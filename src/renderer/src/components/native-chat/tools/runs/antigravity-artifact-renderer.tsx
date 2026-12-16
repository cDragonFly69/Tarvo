import { useState } from 'react'
import {
  Check,
  ChevronRight,
  CircleAlert,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  ListChecks
} from 'lucide-react'
import type {
  AntigravityArtifactItem,
  AntigravityArtifactKind
} from '../../../../../../shared/native-chat/tools/antigravity-timeline-model'
import { cn } from '@/lib/class-names'

function artifactBadge(kind: AntigravityArtifactKind): string {
  switch (kind) {
    case 'implementation-plan':
      return 'Plan'
    case 'task-list':
      return 'Task List'
    case 'walkthrough':
      return 'Walkthrough'
    case 'verification-report':
      return 'Report'
    case 'code-diff':
      return 'Diff'
    case 'screenshot':
      return 'Screenshot'
    case 'browser-recording':
      return 'Recording'
    case 'markdown':
      return 'Doc'
  }
}

function ArtifactIcon({ kind }: { kind: AntigravityArtifactKind }): React.JSX.Element {
  const cls = 'size-3.5 shrink-0 text-[var(--ag-accent)]'
  switch (kind) {
    case 'task-list':
      return <ListChecks aria-hidden className={cls} />
    case 'code-diff':
      return <FileCode2 aria-hidden className={cls} />
    case 'screenshot':
      return <ImageIcon aria-hidden className={cls} />
    case 'browser-recording':
      return <Film aria-hidden className={cls} />
    default:
      return <FileText aria-hidden className={cls} />
  }
}

export function AntigravityArtifactRenderer({
  artifacts
}: {
  artifacts: readonly AntigravityArtifactItem[]
}): React.JSX.Element | null {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  if (artifacts.length === 0) {
    return null
  }
  return (
    <div
      className="space-y-1 rounded-md border border-border/60 bg-accent/10 px-2.5 py-1.5 text-xs"
      data-antigravity-artifacts={artifacts.length}
    >
      <div className="font-medium text-chat-foreground">Artifacts</div>
      <ul className="space-y-1">
        {artifacts.map((artifact) => {
          const isOpen = expandedId === artifact.id
          return (
            <li key={artifact.id} data-antigravity-artifact-kind={artifact.kind}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setExpandedId(isOpen ? null : artifact.id)}
                className="flex w-full min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-accent/25"
              >
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'size-3 shrink-0 text-chat-foreground-faint',
                    isOpen && 'rotate-90'
                  )}
                />
                <ArtifactIcon kind={artifact.kind} />
                <span className="shrink-0 rounded bg-accent/40 px-1 py-0.25 text-[10px] font-medium text-chat-foreground-faint">
                  {artifactBadge(artifact.kind)}
                </span>
                <span className="min-w-0 truncate font-mono text-chat-foreground">
                  {artifact.title}
                </span>
                {artifact.hunkCount ? (
                  <span className="shrink-0 tabular-nums text-chat-foreground-faint">
                    {artifact.hunkCount} hunks
                  </span>
                ) : null}
                {artifact.state === 'failed' ? (
                  <CircleAlert aria-hidden className="ml-auto size-3 shrink-0 text-destructive" />
                ) : artifact.state === 'completed' ? (
                  <Check aria-hidden className="ml-auto size-3 shrink-0 text-[var(--ag-success)]" />
                ) : null}
              </button>
              {isOpen ? (
                <div className="mt-0.5 space-y-0.5 pl-5 text-[11px] text-chat-foreground-faint">
                  {artifact.path ? (
                    <div className="truncate font-mono" title={artifact.path}>
                      {artifact.path}
                    </div>
                  ) : null}
                  {artifact.summary ? <div>{artifact.summary}</div> : null}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
