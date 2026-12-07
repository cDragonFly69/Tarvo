import { ChevronDown, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverArrow, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import { NativeChatModelIcon } from './NativeChatModelIcon'
import { NativeChatModelSources, type NativeChatSourceBrowse } from './NativeChatModelSources'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'

export function NativeChatProviderField(props: {
  icon: React.ReactNode
  label: string
  accessibleName: string
  disabled: boolean
  disabledReason: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const help = t(
    'modelRoute.providerHelp',
    'API providers and subscription accounts configured in CC Switch.'
  )
  return (
    <div data-provider-field className="grid w-38 min-w-0 shrink-0 content-start gap-2">
      <div className="flex min-h-5 items-center gap-1.5 text-xs font-medium text-chat-foreground">
        <span className="truncate">{t('modelRoute.provider', 'Provider')}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              role="img"
              aria-label={help}
              className="grid size-4.5 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
            >
              <Info aria-hidden className="size-3.5" strokeWidth={1.6} />
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">{props.disabledReason ?? help}</TooltipContent>
        </Tooltip>
      </div>
      <Popover
        open={props.open}
        onOpenChange={(next) => props.onOpenChange(next && !props.disabled)}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={props.accessibleName}
            aria-disabled={props.disabled || undefined}
            className={cn(
              'h-9 w-full min-w-0 justify-start gap-2 rounded-lg px-2.5 text-xs font-medium transition-all',
              props.open
                ? 'border-foreground/30 bg-accent text-foreground shadow-xs'
                : 'border-border/80 bg-muted/40 hover:bg-muted/70'
            )}
          >
            <span className="grid shrink-0 place-items-center">{props.icon}</span>
            <span className="min-w-0 flex-1 truncate text-left">{props.label}</span>
            <ChevronDown
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
                props.open && 'rotate-180'
              )}
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          data-source-picker
          tone="source-picker"
          align="start"
          side="top"
          sideOffset={12}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="flex max-h-(--radix-popover-content-available-height) w-96 max-w-(--radix-popover-content-available-width) flex-col overflow-visible border-border/80 bg-popover/98 shadow-2xl backdrop-blur-xl"
        >
          {props.children}
          <PopoverArrow className="fill-popover" width={14} height={7} />
        </PopoverContent>
      </Popover>
    </div>
  )
}

export function NativeChatOptionProviderControl(props: {
  control: NativeChatCcSwitchControl
  alternate: { providers: readonly CcSwitchProvider[]; error: string | null }
  codex?: { providers: readonly CcSwitchProvider[]; error: string | null }
  antigravity: {
    providers: readonly CcSwitchProvider[]
    nativeAccount?: CcSwitchNativeAccount
    activeProviderId?: string
    error: string | null
  }
  currentApp: ModelRouteClientApp
  selectedClient?: ModelRouteClientApp
  currentModel?: string
  modelLabel: string
  sourceLabel: string
  accessibleName: string
  sourceBrowse: NativeChatSourceBrowse | null
  reason: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onBrowse: (target: NativeChatSourceBrowse) => Promise<void>
  onRefresh: () => void
  onManageAccount?: (app: ModelRouteClientApp) => void
}): React.JSX.Element {
  return (
    <NativeChatProviderField
      icon={
        <NativeChatModelIcon
          model={props.selectedClient === 'antigravity' ? 'gemini-4-neon' : props.currentModel}
          label={props.selectedClient === 'antigravity' ? 'Gemini' : props.modelLabel}
          size={14}
        />
      }
      label={props.sourceLabel}
      accessibleName={props.accessibleName}
      disabled={false}
      disabledReason={props.reason}
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      <NativeChatModelSources
        control={props.control}
        alternate={props.alternate}
        codex={props.codex}
        antigravity={props.antigravity}
        currentApp={props.currentApp}
        selectedBrowse={props.sourceBrowse}
        brand={props.sourceBrowse?.brand}
        reason={props.reason}
        onBrowse={props.onBrowse}
        onRefresh={props.onRefresh}
        onManageAccount={props.onManageAccount}
      />
    </NativeChatProviderField>
  )
}
