import { useState } from 'react'
import { Circle, CircleCheck, ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import {
  diffNativeChatTaskLists,
  nativeChatCompletedTaskCount,
  nativeChatTaskChangeWords,
  nativeChatTaskLabel,
  type NativeChatTask,
  type NativeChatTaskChange,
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

function changeLabel(change: NativeChatTaskChange, t: Translate = translate): string {
  const { key, task } = nativeChatTaskChangeWords(change)
  switch (key) {
    case 'added':
      return t('components.native-chat.taskList.added', 'Added {{task}}', { task })
    case 'removed':
      return t('components.native-chat.taskList.removed', 'Removed {{task}}', { task })
    case 'started':
      return t('components.native-chat.taskList.started', 'Started {{task}}', { task })
    case 'finished':
      return t('components.native-chat.taskList.finished', 'Completed {{task}}', { task })
    case 'reset':
      return t('components.native-chat.taskList.reset', 'Marked pending: {{task}}', {
        task
      })
    case 'updated':
      return t('components.native-chat.taskList.updated', 'Updated {{task}}', { task })
  }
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

function AntigravityInProgressStepIcon(): React.JSX.Element {
  return (
    <span aria-hidden className="relative flex size-4 shrink-0 items-center justify-center">
      <svg viewBox="0 0 16 16" fill="none" className="size-4">
        <defs>
          <linearGradient id="ag-step-ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="55%" stopColor="#8b5cf6" />
            <stop offset="100%" stopColor="#ec4899" />
          </linearGradient>
        </defs>
        <circle cx="8" cy="8" r="6.25" stroke="url(#ag-step-ring)" strokeWidth="1.5" />
        <circle cx="8" cy="8" r="2.1" fill="#3b82f6" />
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

function TaskRow({ task, label }: { task: NativeChatTask; label?: string }): React.JSX.Element {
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
            <AntigravityInProgressStepIcon />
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

function Checklist({ list }: { list: TaskList }): React.JSX.Element {
  const t = useTranslate()
  return list.tasks.length === 0 ? (
    <p className="text-xs text-chat-foreground-faint">
      {t('components.native-chat.taskList.empty', 'No tasks')}
    </p>
  ) : (
    <ul aria-label={t('components.native-chat.taskList.title', 'Tasks')} className="space-y-2">
      {list.tasks.map((task, index) => (
        <TaskRow key={`${task.content}:${index}`} task={task} />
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
  previous,
  presentation = 'inline',
  disclosureKey
}: {
  list: TaskList
  previous?: TaskList
  presentation?: 'inline' | 'composer'
  /** Identity the full list's open state is remembered under while its row is unmounted. */
  disclosureKey?: string
}): React.JSX.Element {
  const t = useTranslate()
  const isAntigravity = useIsAntigravityNativeChat()
  const fullList = useNativeChatDisclosure(disclosureKey, false)
  const completed = nativeChatCompletedTaskCount(list)
  const hasInProgress = list.tasks.some((task) => task.status === 'in_progress')
  const allCompleted = list.tasks.length > 0 && completed === list.tasks.length
  const [composerOpen, setComposerOpen] = useState(!allCompleted)

  if (presentation === 'composer') {
    return (
      <div className="space-y-2">
        <Collapsible
          open={composerOpen}
          onOpenChange={setComposerOpen}
          className="rounded-xl border border-border bg-background shadow-xs dark:bg-card"
        >
          {!composerOpen ? (
            <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-left text-xs text-chat-foreground-faint hover:bg-accent/50 hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {allCompleted ? (
                <CircleCheck aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
              ) : (
                <ActiveStepDots />
              )}
              <span className="flex-1 truncate font-medium text-chat-foreground">
                {t('components.native-chat.taskList.title', 'Tasks')}
              </span>
              <span
                className="tabular-nums"
                aria-label={taskProgressLabel(completed, list.tasks.length, t)}
              >
                {completed}/{list.tasks.length}
              </span>
              <ChevronRight aria-hidden className="size-3.5 transition-transform" />
            </CollapsibleTrigger>
          ) : (
            <CollapsibleContent forceMount>
              <div className="relative px-4 py-3">
                <CollapsibleTrigger
                  aria-label={t('components.native-chat.taskList.collapse', 'Collapse task list')}
                  className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-md text-chat-foreground-faint opacity-70 transition-colors hover:bg-accent hover:text-chat-foreground hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronRight aria-hidden className="size-3.5 rotate-90" />
                </CollapsibleTrigger>
                <div className="max-h-52 overflow-y-auto pr-6 scrollbar-sleek">
                  <Checklist list={list} />
                  {list.explanation ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-xs text-chat-foreground-faint">
                      {list.explanation}
                    </p>
                  ) : null}
                </div>
              </div>
            </CollapsibleContent>
          )}
        </Collapsible>
        {hasInProgress ? (
          <div className="px-0.5 text-sm font-normal">
            <span data-task-working-shimmer="">
              {t('components.native-chat.taskList.working', 'Working')}
            </span>
          </div>
        ) : null}
      </div>
    )
  }

  const changes = previous ? diffNativeChatTaskLists(previous, list) : null
  return (
    <div
      data-antigravity-task-card={isAntigravity ? 'true' : undefined}
      className={cn(
        'my-1.5 border text-sm',
        isAntigravity
          ? 'rounded-2xl border-border bg-background px-4 py-3.5 shadow-xs dark:bg-card'
          : 'rounded-xl border-border bg-background/80 px-4 py-3 dark:bg-card/80'
      )}
    >
      {changes ? (
        <div className="space-y-2">
          {changes.length > 0 ? (
            <ul className="space-y-1.5">
              {changes.map((change, index) => (
                <TaskRow
                  key={`${change.kind}:${index}`}
                  task={change.task}
                  label={changeLabel(change, t)}
                />
              ))}
            </ul>
          ) : (
            <p className="text-xs text-chat-foreground-faint">
              {t('components.native-chat.taskList.unchanged', 'Tasks unchanged')}
            </p>
          )}
          <Collapsible open={fullList.open} onOpenChange={fullList.setOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="group flex items-center gap-1 rounded py-0.5 text-xs text-chat-foreground-faint hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRight
                  aria-hidden
                  className="size-3.5 transition-transform group-data-[state=open]:rotate-90"
                />
                <span>{t('components.native-chat.taskList.showAll', 'Full task list')}</span>
                <span
                  className="ml-1 tabular-nums"
                  aria-label={taskProgressLabel(completed, list.tasks.length, t)}
                >
                  {completed}/{list.tasks.length}
                </span>
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent animation="height" className="pt-2">
              <Checklist list={list} />
            </CollapsibleContent>
          </Collapsible>
        </div>
      ) : (
        <Checklist list={list} />
      )}
      {list.explanation ? (
        <p className="mt-2 whitespace-pre-wrap break-words text-xs text-chat-foreground-faint">
          {list.explanation}
        </p>
      ) : null}
    </div>
  )
}
