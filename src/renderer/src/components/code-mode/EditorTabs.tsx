import { useLayoutEffect, useRef } from 'react'
import { useStore } from 'zustand'
import { Pin, PinOff, X, Loader2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { disambiguateTitles } from '@/vendor/openidea/editor/core/model/tabTitles'
import type { Tab } from '@/vendor/openidea/editor/core/model/tabs'
import { cn } from '@/lib/class-names'
import type { Documents } from './openidea-documents'

export function ToolButton({
  label,
  children,
  active,
  disabled,
  showLabel,
  onClick
}: {
  label: string
  children: React.ReactNode
  active?: boolean
  disabled?: boolean
  /** Windows TCode action bar shows the action name beside the icon. */
  showLabel?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-inset"
          size={showLabel ? 'sm' : 'icon-sm'}
          aria-label={label}
          aria-pressed={active}
          className={cn(
            'shrink-0 text-muted-foreground',
            showLabel && 'gap-1.5',
            active && 'bg-accent text-accent-foreground'
          )}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
          {showLabel ? <span className="text-xs">{label}</span> : null}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function EditorTabs({
  documents,
  close,
  revert
}: {
  documents: Documents
  close: (tab: Tab) => void
  revert: (tab: Tab) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { tabs, dirty, pending } = useStore(documents.store)
  const pane = tabs.panes[tabs.activePane]
  const hints = disambiguateTitles(pane.tabs.map((tab) => tab.input.key))
  const selected = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [pane.active])
  return (
    <div
      data-editor-tabs=""
      className="scrollbar-sleek flex h-10 shrink-0 overflow-x-auto overflow-y-hidden border-b border-border bg-muted/40"
    >
      {pane.tabs.map((tab) => {
        const path = tab.input.key
        const active = tab.id === pane.active
        const hint = hints.get(path)
        return (
          <div
            key={tab.id}
            ref={active ? selected : undefined}
            title={path}
            data-current={active || undefined}
            className={cn(
              'group flex max-w-80 shrink-0 items-center border-r border-border px-1 text-muted-foreground hover:bg-accent',
              active && 'bg-editor-surface text-foreground'
            )}
            onAuxClick={(event) => {
              if (event.button === 1) {
                close(tab)
              }
            }}
          >
            <Button
              variant="ghost-inset"
              className={cn('min-w-0 shrink gap-1.5 px-1.5 text-sm', tab.preview && 'italic')}
              onClick={() => documents.activate(tab.id)}
              onDoubleClick={() => documents.open(path)}
            >
              <FileTypeIcon filePath={path} className="size-4 shrink-0" />
              <span className="truncate">{path.split('/').at(-1)}</span>
              {hint ? <span className="truncate text-xs text-muted-foreground">{hint}</span> : null}
              {dirty.has(path) ? (
                <span className="size-1.5 shrink-0 rounded-full bg-foreground" />
              ) : null}
            </Button>
            {active && dirty.has(path) ? (
              <ToolButton
                label={t('codeMode.revert', 'Revert file')}
                disabled={pending.has(path)}
                onClick={() => revert(tab)}
              >
                <Undo2 />
              </ToolButton>
            ) : null}
            {active || tab.pinned ? (
              <ToolButton
                label={tab.pinned ? t('codeMode.unpin', 'Unpin') : t('codeMode.pin', 'Pin')}
                active={tab.pinned}
                onClick={() => documents.pin(tab.id)}
              >
                {tab.pinned ? <PinOff /> : <Pin />}
              </ToolButton>
            ) : null}
            <ToolButton
              label={t('codeMode.close', 'Close {{file}}', { file: path })}
              disabled={pending.has(path)}
              onClick={() => close(tab)}
            >
              {pending.has(path) ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : (
                <X />
              )}
            </ToolButton>
          </div>
        )
      })}
    </div>
  )
}
