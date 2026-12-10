import { useState, type ReactNode, type RefObject } from 'react'
import { Check, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command'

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
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Command
          surface={rail ? 'menu' : 'inline'}
          density={rail ? 'brand-models' : 'model-picker'}
          className={cn('min-h-0', (rail || fillHeight) && 'h-auto flex-1')}
          label={searchLabel}
          filter={filter}
          defaultValue={defaultValue}
        >
          <div className={cn(rail && 'px-3 pt-3 pb-1.5')}>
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
              variant={rail ? 'model-picker' : 'default'}
              className={cn(rail && 'text-sm')}
              wrapperClassName={cn(
                rail && 'h-9 rounded-lg border border-border/80 bg-muted/40 px-3 py-0'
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
          <div className="shrink-0 border-t border-border/70 bg-popover px-3 py-2.5">{footer}</div>
        ) : null}
      </div>
    </div>
  )
}

export function ModelPickerItem({
  label,
  subtitle,
  description,
  icon,
  brandRow = false,
  capabilities,
  current,
  ...props
}: React.ComponentProps<typeof CommandItem> & {
  label: string
  subtitle?: string
  description?: string
  icon?: ReactNode
  brandRow?: boolean
  capabilities?: ReactNode
  current: boolean
}) {
  if (brandRow) {
    return (
      <CommandItem {...props} selection="model-brand" aria-current={current || undefined}>
        <div className="flex w-full min-w-0 items-center gap-3">
          {icon ? <span className="grid size-7 shrink-0 place-items-center">{icon}</span> : null}
          <span
            className={cn(
              'flex min-w-0 flex-col gap-0.5',
              description ? 'shrink-0 sm:max-w-44' : 'flex-1'
            )}
          >
            <span
              className="truncate text-sm leading-5 font-semibold tracking-tight"
              translate="no"
            >
              {label}
            </span>
            {subtitle ? (
              <span className="truncate text-[11px] leading-tight text-muted-foreground">
                {subtitle}
              </span>
            ) : null}
          </span>
          {description ? (
            <>
              <span aria-hidden className="hidden h-6 w-px shrink-0 bg-border/60 sm:block" />
              <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:block">
                {description}
              </span>
            </>
          ) : (
            <span className="flex-1" />
          )}
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {capabilities}
            <span
              aria-hidden
              data-model-row-check={current || undefined}
              className="grid size-5 shrink-0 place-items-center text-foreground"
            >
              {current ? <Check className="size-4" strokeWidth={2.2} /> : null}
            </span>
          </span>
        </div>
      </CommandItem>
    )
  }
  return (
    <CommandItem {...props} selection="palette" aria-current={current || undefined}>
      {icon}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm leading-5 font-medium tracking-tight" translate="no">
            {label}
          </span>
          {current ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
        </span>
        {description ? (
          <span className="truncate text-2xs leading-snug text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
      {capabilities}
    </CommandItem>
  )
}
