import { Check, Circle, CircleAlert, CircleMinus, Dot } from 'lucide-react'
import type { AntigravityTaskItem } from '../../../../../../shared/native-chat/tools/antigravity-timeline-model'
import { cn } from '@/lib/class-names'

export function AntigravityTaskRenderer({
  tasks
}: {
  tasks: readonly AntigravityTaskItem[]
}): React.JSX.Element | null {
  if (tasks.length === 0) {
    return null
  }
  const doneCount = tasks.filter((task) => task.status === 'done').length
  return (
    <div
      className="rounded-md border border-border/60 bg-accent/10 px-2.5 py-1.5 text-xs"
      data-antigravity-task-list={tasks.length}
    >
      <div className="mb-1 flex items-center justify-between text-chat-foreground-faint">
        <span className="font-medium text-chat-foreground">Tasks</span>
        <span className="tabular-nums">
          {doneCount}/{tasks.length}
        </span>
      </div>
      <ul className="space-y-0.5">
        {tasks.map((task) => {
          const Icon =
            task.status === 'done'
              ? Check
              : task.status === 'in_progress'
                ? Dot
                : task.status === 'failed'
                  ? CircleAlert
                  : task.status === 'skipped'
                    ? CircleMinus
                    : Circle
          return (
            <li
              key={task.id}
              className="flex min-w-0 items-center gap-1.5"
              style={task.depth > 0 ? { paddingLeft: `${task.depth * 12}px` } : undefined}
              data-antigravity-task-status={task.status}
            >
              <Icon
                aria-hidden
                className={cn(
                  'size-3 shrink-0',
                  task.status === 'done' && 'text-[var(--ag-success)]',
                  task.status === 'in_progress' && 'animate-pulse text-[var(--ag-accent)]',
                  task.status === 'failed' && 'text-destructive',
                  (task.status === 'pending' || task.status === 'skipped') &&
                    'text-chat-foreground-faint'
                )}
              />
              <span
                className={cn(
                  'truncate',
                  task.status === 'done'
                    ? 'text-chat-foreground-faint line-through'
                    : 'text-chat-foreground'
                )}
              >
                {task.title}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
