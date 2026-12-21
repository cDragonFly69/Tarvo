import { useId } from 'react'
import { Circle, CircleCheck, ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import {
  nativeChatCompletedTaskCount,
  nativeChatTaskLabel,
  type NativeChatTask,
  type NativeChatTaskList as TaskList
} from '../../../../../../shared/native-chat/input/task-lists/native-chat-task-list'

function statusLabel(task: NativeChatTask, t: Translate = translate): string {
  if (task.status === 'completed') {
    return t('components.native-chat.taskList.completed', 'Completed')
  }
  if (task.status === 'in_progress') {
    return t('components.native-chat.taskList.inProgress', 'In progress')
  }
  return t('components.native-chat.taskList.pending', 'Pending')
}

function ActiveStepDots({ className }: { className?: string }): React.JSX.Element {
  return (
    <span
      aria-hidden
      data-task-step-dots=""
      className={cn('text-chat-foreground-strong', className)}
    >
      <span />
      <span />
      <span />
      <span />
    </span>
  )
}

function AntigravityInProgressStepIcon({ active = true }: { active?: boolean }): React.JSX.Element {
  const gradientId = useId().replace(/:/g, '')
  return (
    <span
      aria-hidden
      data-ag-step-spinning={active ? 'true' : 'false'}
      className="relative flex size-4 shrink-0 items-center justify-center"
    >
      <svg viewBox="0 0 16 16" fill="none" className="size-4">
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="55%" stopColor="#8b5cf6" />
            <stop offset="100%" stopColor="#ec4899" />
          </linearGradient>
        </defs>
        <circle
          cx="8"
          cy="8"
          r="6.25"
          stroke="currentColor"
          strokeOpacity="0.16"
          strokeWidth="1.5"
        />
        <g
          className={cn(
            'origin-center',
            active && 'animate-spin [animation-duration:1.25s] motion-reduce:animate-none'
          )}
        >
          <circle
            cx="8"
            cy="8"
            r="6.25"
            stroke={`url(#${gradientId})`}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeDasharray="29 10.3"
          />
        </g>
        <circle
          cx="8"
          cy="8"
          r="2.1"
          fill="#3b82f6"
          className={cn(active && 'animate-pulse motion-reduce:animate-none')}
        />
      </svg>
    </span>
  )
}

function AntigravityPendingStepIcon(): React.JSX.Element {
  return (
    <span
      aria-hidden
      className="flex size-4 shrink-0 items-center justify-center text-chat-foreground-faint opacity-70"
    >
      <svg viewBox="0 0 16 16" fill="none" className="size-4">
        <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.35" />
        <circle cx="8" cy="8" r="1.5" fill="currentColor" />
      </svg>
    </span>
  )
}

function TaskRow({
  task,
  label,
  active = true
}: {
  task: NativeChatTask
  label?: string
  active?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const isAntigravity = useIsAntigravityNativeChat()
  return (
    <li
      data-task-status={task.status}
      className={cn(
        'flex items-start gap-2.5 text-sm leading-snug',
        task.status === 'completed' && 'text-chat-foreground-faint',
        task.status === 'in_progress' && 'font-medium text-chat-foreground-strong',
        task.status === 'pending' && 'text-chat-foreground'
      )}
    >
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
        {task.status === 'completed' ? (
          <CircleCheck
            aria-hidden
            className={cn(
              'size-4',
              isAntigravity ? 'text-[var(--ag-success)]' : 'text-chat-foreground-faint'
            )}
            strokeWidth={1.75}
          />
        ) : task.status === 'in_progress' ? (
          isAntigravity ? (
            <AntigravityInProgressStepIcon active={active} />
          ) : (
            <ActiveStepDots />
          )
        ) : isAntigravity ? (
          <AntigravityPendingStepIcon />
        ) : (
          <Circle
            aria-hidden
            className="size-4 text-chat-foreground-faint opacity-55"
            strokeWidth={1.75}
          />
        )}
      </span>
      <span className="sr-only">{statusLabel(task, t)}: </span>
      <span className="min-w-0 whitespace-pre-wrap break-words">
        {label ?? nativeChatTaskLabel(task)}
      </span>
    </li>
  )
}

function Checklist({ list, active }: { list: TaskList; active: boolean }): React.JSX.Element {
  const t = useTranslate()
  return list.tasks.length === 0 ? (
    <p className="text-xs text-chat-foreground-faint">
      {t('components.native-chat.taskList.empty', 'No tasks')}
    </p>
  ) : (
    <ul aria-label={t('components.native-chat.taskList.title', 'Tasks')} className="space-y-2">
      {list.tasks.map((task, index) => (
        <TaskRow key={`${task.content}:${index}`} task={task} active={active} />
      ))}
    </ul>
  )
}

function taskProgressLabel(completed: number, total: number, t: Translate = translate): string {
  return t(
    'components.native-chat.taskList.progress',
    '{{completed}} of {{count}} tasks completed',
    { completed, count: total, defaultValue_one: '{{completed}} of {{count}} task completed' }
  )
}

export function NativeChatTaskList({
  list,
  active = false,
  disclosureKey
}: {
  list: TaskList
  active?: boolean
  disclosureKey?: string
}): React.JSX.Element {
  const t = useTranslate()
  const isAntigravity = useIsAntigravityNativeChat()
  const completed = nativeChatCompletedTaskCount(list)
  const running = active && completed < list.tasks.length
  // A finished run gets its own disclosure choice; opening live details cannot pin them open.
  const disclosure = useNativeChatDisclosure(
    disclosureKey === undefined ? undefined : `${disclosureKey}:${running ? 'active' : 'settled'}`,
    running
  )
  return (
    <Collapsible open={disclosure.open} onOpenChange={disclosure.setOpen} data-turn-task-summary="">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group flex min-h-7 items-center gap-1.5 rounded-md px-1 text-xs text-chat-foreground-faint hover:bg-accent/20 hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-label={taskProgressLabel(completed, list.tasks.length, t)}
        >
          <ChevronRight
            aria-hidden
            className="size-3.5 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none"
          />
          {running ? (
            <ActiveStepDots />
          ) : completed === list.tasks.length ? (
            <CircleCheck aria-hidden className="size-3.5" />
          ) : (
            <Circle aria-hidden className="size-3.5" />
          )}
          <span className="tabular-nums">
            {completed}/{list.tasks.length}
          </span>
          <span>{t('components.native-chat.taskList.title', 'Tasks')}</span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent animation="height">
        <div
          data-antigravity-task-card={isAntigravity ? 'true' : undefined}
          className={cn(
            'my-1.5 border border-border bg-background text-sm shadow-xs dark:bg-card',
            isAntigravity ? 'rounded-2xl px-4 py-3.5' : 'rounded-xl px-4 py-3'
          )}
        >
          <Checklist list={list} active={active} />
          {list.explanation ? (
            <p className="mt-2 whitespace-pre-wrap break-words text-xs text-chat-foreground-faint">
              {list.explanation}
            </p>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
