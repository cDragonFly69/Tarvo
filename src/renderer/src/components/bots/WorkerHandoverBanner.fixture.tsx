import { defineFixture } from '../../component-fixtures/component-fixture'
import type { WorkerHandover } from '../../../../shared/workers/worker-handover'
import { WorkerHandoverBanner } from './WorkerHandoverBanner'

const quotaHandover: WorkerHandover = {
  handedOverTo: {
    dispatchId: 'ctx_replacement',
    sessionId: 'chat-replacement',
    title: '继续修复账单问题',
    agent: 'codex',
    providerLabel: 'Work account',
    model: 'gpt-5.5',
    effort: 'high',
    worktreeId: 'wt-billing'
  },
  reason: 'quota-paused',
  at: 1_700_000_000_000
}

const supersededHandover: WorkerHandover = {
  handedOverTo: {
    dispatchId: 'ctx_takeover',
    sessionId: 'chat-takeover',
    title: '接手发布检查',
    agent: 'claude',
    providerLabel: 'Team account',
    model: 'claude-sonnet-4-5',
    worktreeId: 'wt-release'
  },
  reason: 'superseded',
  at: 1_700_000_060_000
}

function WorkerLine({
  title,
  detail,
  tone
}: {
  title: string
  detail: string
  tone: 'failed' | 'running'
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-md px-2 py-1.5">
      <span
        className={
          tone === 'failed'
            ? 'mt-1 size-2 shrink-0 rounded-full bg-destructive'
            : 'mt-1 size-2 shrink-0 rounded-full bg-agent-working'
        }
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-foreground">{title}</span>
        <span className="block truncate text-2xs text-muted-foreground">{detail}</span>
      </span>
    </div>
  )
}

export const handoverBanner = defineFixture({
  width: 480,
  render: () => (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3 text-xs text-foreground">
      <WorkerLine title="账单修复" detail="Codex · 额度暂停" tone="failed" />
      <WorkerHandoverBanner handover={quotaHandover} onOpen={() => {}} className="ml-4 w-auto" />
      <div className="my-1 border-t border-border" />
      <WorkerLine title="发布检查" detail="Claude · 已由新会话接替" tone="failed" />
      <WorkerHandoverBanner
        handover={supersededHandover}
        onOpen={() => {}}
        className="ml-4 w-auto"
      />
      <div className="my-1 border-t border-border" />
      <WorkerLine
        title="继续修复账单问题"
        detail="Codex · gpt-5.5 · high · 运行中"
        tone="running"
      />
    </div>
  )
})
