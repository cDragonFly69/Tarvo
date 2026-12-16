import { useState, type ReactNode, type RefObject } from 'react'
import { Check, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

export function ModelPicker({
  rail,
  footer,
  children,
  searchRef,
  searchLabel,
  query,
  onQueryChange,
  fillHeight,
  busy,
  defaultValue,
  filter,
  notice,
  pageKey
}: {
  rail?: ReactNode
  footer?: ReactNode
  children: ReactNode
  searchRef: RefObject<HTMLInputElement | null>
  searchLabel: string
  query: string
  onQueryChange: (query: string) => void
  fillHeight: boolean
  busy: boolean
  defaultValue?: string
  filter: (value: string, search: string, keywords?: string[]) => number
  notice?: ReactNode
  pageKey?: string
}) {
  const t = useTranslate()
  const [keyboardBrowsing, setKeyboardBrowsing] = useState(false)
  return (
    <div
      data-slot="model-picker"
      data-keyboard-browsing={keyboardBrowsing || undefined}
      onKeyDownCapture={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          setKeyboardBrowsing(true)
        }
      }}
      onPointerMoveCapture={() => {
        if (keyboardBrowsing) {
          setKeyboardBrowsing(false)
        }
      }}
      className={cn(
        'group/model-picker flex min-h-0 min-w-0 flex-auto overflow-hidden',
        rail ? 'h-108 max-h-full bg-popover' : 'bg-muted/30'
      )}
    >
      {rail}
      <TooltipProvider delayDuration={300}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Command
            surface={rail ? 'menu' : 'inline'}
            density={rail ? 'brand-models' : 'model-picker'}
            className={cn('min-h-0', (rail || fillHeight) && 'h-auto flex-1')}
            label={searchLabel}
            filter={filter}
            defaultValue={defaultValue}
          >
            <div
              data-model-picker-search=""
              className={cn('shrink-0', (rail || fillHeight) && 'px-3 pt-3 pb-1.5')}
            >
              <CommandInput
                ref={searchRef}
                placeholder={searchLabel}
                aria-label={searchLabel}
                value={query}
                onValueChange={onQueryChange}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    event.stopPropagation()
                    onQueryChange('')
                  }
                }}
                variant={rail || fillHeight ? 'model-picker' : 'default'}
                className={cn((rail || fillHeight) && 'text-sm')}
                wrapperClassName={cn(
                  (rail || fillHeight) &&
                    'h-9 rounded-lg border border-border/80 bg-muted/40 px-3 py-0'
                )}
                trailing={
                  <>
                    {query && (
                      <Button
                        variant="ghost"
                        size="model-search-clear"
                        aria-label={t('workspace.links.clearSearch', 'Clear search')}
                        onClick={() => {
                          onQueryChange('')
                          searchRef.current?.focus({ preventScroll: true })
                        }}
                      >
                        <X aria-hidden className="size-3" />
                      </Button>
                    )}
                  </>
                }
              />
            </div>
            {notice}
            <CommandList
              key={pageKey}
              data-model-picker-list=""
              data-model-picker-scroll={rail ? '' : undefined}
              animateHeight={!rail && !fillHeight}
              className={cn(
                rail
                  ? 'min-h-0 max-h-none flex-1 overscroll-contain'
                  : fillHeight
                    ? 'min-h-0 max-h-none flex-1 overflow-hidden [&_[cmdk-list-sizer]]:h-full'
                    : 'max-h-[min(16rem,42dvh)]'
              )}
              aria-busy={busy}
              onMouseDown={(event) => {
                event.preventDefault()
                searchRef.current?.focus({ preventScroll: true })
              }}
            >
              {children}
            </CommandList>
          </Command>
          {footer ? (
            <div className="shrink-0 border-t border-border/70 bg-popover px-3 py-2.5">
              {footer}
            </div>
          ) : null}
        </div>
      </TooltipProvider>
    </div>
  )
}

export function ModelPickerItem({
  label,
  subtitle: _subtitle,
  description,
  modelId,
  icon,
  brandRow = false,
  capabilities,
  current,
  ...props
}: React.ComponentProps<typeof CommandItem> & {
  label: string
  subtitle?: string
  description?: string
  /** The underlying model ID, shown under the label when it differs from the display name. */
  modelId?: string
  icon?: ReactNode
  brandRow?: boolean
  capabilities?: ReactNode
  current: boolean
}) {
  const idLine =
    modelId && modelId !== label ? (
      <span
        data-model-id=""
        translate="no"
        className="font-mono text-2xs leading-snug text-muted-foreground break-all"
      >
        {modelId}
      </span>
    ) : null
  if (brandRow) {
    const rowContent = (
      <div className="flex w-full min-w-0 items-start gap-2.5">
        {icon ? (
          <span className="mt-0.5 grid size-4 shrink-0 place-items-center">{icon}</span>
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className="wrap-anywhere whitespace-normal text-sm leading-5 font-normal"
            translate="no"
            title={description ? undefined : label}
          >
            {label}
          </span>
          {idLine}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2.5 self-center">
          {capabilities}
          <span
            aria-hidden
            data-model-row-check={current || undefined}
            className="grid size-4 shrink-0 place-items-center text-foreground"
          >
            {current ? <Check className="size-3.5" strokeWidth={2.2} /> : null}
          </span>
        </span>
      </div>
    )
    return (
      <CommandItem {...props} selection="model-brand" aria-current={current || undefined}>
        {description ? (
          <Tooltip>
            <TooltipTrigger asChild>{rowContent}</TooltipTrigger>
            <TooltipContent side="top" sideOffset={6} className="max-w-72">
              {description}
            </TooltipContent>
          </Tooltip>
        ) : (
          rowContent
        )}
      </CommandItem>
    )
  }
  return (
    <CommandItem {...props} selection="palette" aria-current={current || undefined}>
      {icon}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className="wrap-anywhere whitespace-normal text-sm leading-5 font-normal"
          translate="no"
          title={description || idLine ? undefined : label}
        >
          {label}
        </span>
        {description ? (
          <span className="wrap-anywhere whitespace-normal text-xs leading-snug text-muted-foreground">
            {description}
          </span>
        ) : null}
        {idLine}
      </span>
      {current ? (
        <Check aria-hidden data-model-row-check="" className="size-3.5 shrink-0 self-center" />
      ) : null}
      {capabilities}
    </CommandItem>
  )
}
