import { useEffect, useRef, type KeyboardEvent } from 'react'
import { Crown, Layers, LayoutGrid } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { NativeChatBrandIcon } from './NativeChatModelIcon'
import { clientModelBrand, modelBrandName } from './native-chat-model-brand'
import type {
  ProviderSourceCategoryId,
  ProviderSourceCategoryItem
} from './provider-source-categories'

function categoryFullLabel(item: ProviderSourceCategoryItem, t: Translate): string {
  switch (item.kind) {
    case 'accounts':
      return t('modelRoute.sourceCategoryAccountsFull', 'Signed-in & subscription accounts')
    case 'client':
      return item.clientApp === 'claude'
        ? t('modelRoute.claudeClient', 'Claude Code')
        : item.clientApp === 'antigravity'
          ? t('modelRoute.antigravityClient', 'Gemini · Antigravity')
          : item.clientApp === 'dsh'
            ? 'DeepSeek Harness'
            : item.clientApp === 'grok'
              ? 'Grok'
              : t('modelRoute.codexClient', 'Codex')
    case 'ccs-brand':
      return item.brand ? modelBrandName(item.brand, t) : ''
    case 'ccs-other':
      return t('modelRoute.sourceCategoryCcsOtherFull', 'Other CC Switch API providers')
    case 'all':
      return modelBrandName('all', t)
  }
}

function categoryIcon(item: ProviderSourceCategoryItem): React.JSX.Element {
  switch (item.kind) {
    case 'accounts':
      return (
        <Crown
          aria-hidden
          className="size-[15px] fill-amber-500/25 text-amber-500 dark:fill-amber-400/25 dark:text-amber-400"
          strokeWidth={2}
        />
      )
    case 'client':
      return (
        <NativeChatBrandIcon
          brand={item.clientApp ? clientModelBrand(item.clientApp) : 'other'}
          size={15}
        />
      )
    case 'ccs-brand':
      return <NativeChatBrandIcon brand={item.brand ?? 'other'} size={15} />
    case 'ccs-other':
      return <Layers aria-hidden className="size-[15px]" strokeWidth={1.85} />
    case 'all':
      return <LayoutGrid aria-hidden className="size-[15px]" strokeWidth={1.85} />
  }
}

export function NativeChatModelSourceNav(props: {
  categories: readonly ProviderSourceCategoryItem[]
  selected: ProviderSourceCategoryId
  busy: boolean
  onSelect: (category: ProviderSourceCategoryId) => void
}): React.JSX.Element {
  const t = useTranslate()
  const scrollerRef = useRef<HTMLDivElement>(null)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const scroller = scrollerRef.current
      const activeButton = scroller?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      if (!scroller || !activeButton) {
        return
      }
      const left = activeButton.offsetLeft
      const right = left + activeButton.offsetWidth
      if (left < scroller.scrollLeft) {
        scroller.scrollLeft = Math.max(0, left - 8)
      } else if (right > scroller.scrollLeft + scroller.clientWidth) {
        scroller.scrollLeft = right - scroller.clientWidth + 8
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [props.selected])

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const total = props.categories.length
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % total
        : event.key === 'ArrowLeft'
          ? (index + total - 1) % total
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? total - 1
              : null
    if (next !== null) {
      event.preventDefault()
      buttons.current[next]?.focus()
    }
  }

  return (
    <div
      className="shrink-0 border-b border-border/60 px-3 py-2"
      role="toolbar"
      aria-label={t('modelRoute.sourceCategories', 'Provider categories')}
      aria-orientation="horizontal"
      data-source-category-nav=""
    >
      <div
        ref={scrollerRef}
        className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {props.categories.map((item, index) => {
          const fullLabel = categoryFullLabel(item, t)
          const active = props.selected === item.id
          return (
            <Tooltip key={item.id}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className={cn(
                    'h-7 w-9 shrink-0 rounded-full border transition-all duration-150',
                    active
                      ? 'border-foreground/35 bg-accent text-foreground shadow-xs hover:bg-accent'
                      : 'border-border/70 bg-muted/40 text-muted-foreground hover:border-border hover:bg-accent/60 hover:text-foreground'
                  )}
                  ref={(node) => {
                    buttons.current[index] = node
                  }}
                  aria-label={fullLabel}
                  aria-pressed={active}
                  data-source-category={item.id}
                  data-current={active || undefined}
                  disabled={props.busy}
                  tabIndex={active ? 0 : -1}
                  onClick={() => props.onSelect(item.id)}
                  onKeyDown={(event) => onKeyDown(event, index)}
                >
                  {categoryIcon(item)}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {fullLabel} ({item.count})
              </TooltipContent>
            </Tooltip>
          )
        })}
      </div>
    </div>
  )
}
