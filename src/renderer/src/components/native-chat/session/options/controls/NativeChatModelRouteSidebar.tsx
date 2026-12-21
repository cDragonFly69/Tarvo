import { useEffect, useRef, type KeyboardEvent } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatBrandIcon } from './NativeChatModelIcon'
import {
  CORE_MODEL_BRANDS,
  MODEL_BRAND_ORDER,
  modelBrandName,
  modelBrandShortName,
  type NativeChatModelBrand
} from './native-chat-model-brand'

type Brand = 'all' | NativeChatModelBrand

export function NativeChatModelRouteSidebar(props: {
  available: ReadonlySet<NativeChatModelBrand>
  brand: Brand
  onBrand: (brand: Brand) => void
  busy: boolean
  includeAll?: boolean
  onAddProvider?: () => void
  compact?: boolean
  footer?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const rail = useRef<HTMLDivElement>(null)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const fixed = new Set<NativeChatModelBrand>(CORE_MODEL_BRANDS)
  const scrollableBrands: Brand[] = MODEL_BRAND_ORDER.filter((id) =>
    props.compact
      ? fixed.has(id) || props.available.has(id)
      : fixed.has(id) || id === 'other' || props.available.has(id)
  )
  const allBrands: Brand[] = props.includeAll ? [...scrollableBrands, 'all'] : scrollableBrands
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const scroller = rail.current
      const selected = scroller?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      if (!scroller || !selected) {
        return
      }
      const top = selected.offsetTop
      const bottom = top + selected.offsetHeight
      if (top < scroller.scrollTop) {
        scroller.scrollTop = top
      } else if (bottom > scroller.scrollTop + scroller.clientHeight) {
        scroller.scrollTop = bottom - scroller.clientHeight
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [props.brand])
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next =
      event.key === 'ArrowDown'
        ? (index + 1) % allBrands.length
        : event.key === 'ArrowUp'
          ? (index + allBrands.length - 1) % allBrands.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? allBrands.length - 1
              : null
    if (next !== null) {
      event.preventDefault()
      buttons.current[next]?.focus()
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      rail.current
        ?.closest('[data-slot="model-picker"]')
        ?.querySelector<HTMLInputElement>('[cmdk-input]')
        ?.focus()
    }
  }

  const renderBrandButton = (id: Brand, index: number) => {
    const fullLabel = modelBrandName(id, t)
    const shortLabel = modelBrandShortName(id, t)
    const active = props.brand === id
    return (
      <Tooltip key={id}>
        <TooltipTrigger asChild>
          <Button
            size="menu"
            variant="ghost"
            className={cn(
              'h-auto w-full shrink-0 flex-col gap-1 rounded-xl px-1 py-2 text-2xs leading-tight font-medium transition-all duration-200',
              active
                ? 'bg-popover text-foreground shadow-xs ring-1 ring-border hover:bg-popover dark:bg-accent dark:text-foreground dark:ring-border/80'
                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
            )}
            ref={(node) => {
              buttons.current[index] = node
            }}
            aria-label={fullLabel}
            aria-pressed={active}
            data-model-brand={id}
            data-current={active || undefined}
            disabled={props.busy}
            tabIndex={active || (props.brand === 'all' && index === 0) ? 0 : -1}
            onClick={() => props.onBrand(id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <NativeChatBrandIcon brand={id} size={20} />
            <span data-model-brand-label="" className="whitespace-nowrap">
              {shortLabel}
            </span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right">{fullLabel}</TooltipContent>
      </Tooltip>
    )
  }

  return (
    <div
      className="relative flex min-h-0 w-[104px] shrink-0 flex-col border-r border-border/60 bg-muted/50"
      data-model-brand-sidebar=""
      role="toolbar"
      aria-label={t('modelRoute.brands', 'AI providers')}
      aria-orientation="vertical"
    >
      <div
        ref={rail}
        data-model-brand-scroll=""
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden overscroll-contain px-1.5 pt-1.5 pb-2 scrollbar-sleek"
      >
        {scrollableBrands.map((id, index) => renderBrandButton(id, index))}
      </div>
      {props.includeAll || props.onAddProvider ? (
        <div className="flex shrink-0 flex-col gap-1 border-t border-border/60 p-1.5">
          {props.includeAll ? renderBrandButton('all', scrollableBrands.length) : null}
          {props.onAddProvider ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="menu"
                  variant="ghost"
                  disabled={props.busy}
                  onClick={props.onAddProvider}
                  aria-label={t('modelRoute.addProvider', 'Add provider or sign in')}
                  className="h-auto w-full shrink-0 flex-col gap-1 rounded-xl border border-dashed border-border/70 px-1 py-1.5 text-2xs leading-tight font-medium text-muted-foreground hover:border-border hover:bg-accent/60 hover:text-foreground"
                >
                  <Plus aria-hidden className="size-4" />
                  <span className="whitespace-nowrap">
                    {t('modelRoute.addProviderShort', 'Add')}
                  </span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t('modelRoute.addProvider', 'Add provider or sign in')}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
      {props.footer ? (
        <div className="relative shrink-0 border-t border-border/60 p-1.5">{props.footer}</div>
      ) : null}
    </div>
  )
}
