import { Check, ChevronDown, Lock, Pin, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { ProxyControllerState } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function NetworkProxyNodePinBar({
  state,
  busy,
  error,
  onPinCurrent,
  onSelectNode,
  onRestoreOriginal
}: {
  state: ProxyControllerState | null
  busy?: boolean
  error?: string | null
  onPinCurrent: () => void
  onSelectNode: (node: string) => void
  onRestoreOriginal: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [pickerOpen, setPickerOpen] = useState(false)

  if (!state?.available || !state.currentNode) {
    return null
  }

  const showAutoWarning = state.isAutoSwitch && !state.isPinned
  const canSwitch = state.candidateNodes.length > 1
  const statusKind = state.isPinned ? 'pinned' : showAutoWarning ? 'auto' : 'fixed'

  const statusBadge = state.isPinned
    ? t('components.rightSidebar.network.nodePinBadgePinned', 'Pinned')
    : showAutoWarning
      ? t('components.rightSidebar.network.nodePinBadgeAuto', 'Auto-switch')
      : t('components.rightSidebar.network.nodePinBadgeFixed', 'Fixed')

  const hintText = state.isPinned
    ? t(
        'components.rightSidebar.network.nodePinHintPinned',
        'Pinned to this node so chats stay on one exit.'
      )
    : showAutoWarning
      ? t(
          'components.rightSidebar.network.nodePinHintAuto',
          'This node switches automatically. Pin it to avoid mid-chat drops.'
        )
      : t(
          'components.rightSidebar.network.nodePinHintFixed',
          'Using a fixed node. Switch anytime below.'
        )

  return (
    <div
      data-network-proxy-node-pin-bar=""
      data-network-proxy-node-status={statusKind}
      className={cn(
        'flex flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-[11px]',
        state.isPinned
          ? 'border-emerald-500/30 bg-emerald-500/5'
          : showAutoWarning
            ? 'border-amber-500/35 bg-amber-500/5'
            : 'border-border/70 bg-muted/25'
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {state.isPinned ? (
            <Lock
              size={12}
              className="shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
          ) : (
            <Pin
              size={12}
              className={cn(
                'shrink-0',
                showAutoWarning ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'
              )}
              aria-hidden
            />
          )}
          <span
            className="min-w-0 truncate font-medium text-foreground"
            title={state.currentNode}
            data-network-proxy-node-name=""
          >
            {state.currentNode}
          </span>
        </span>
        <span
          className={cn(
            'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none',
            state.isPinned
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : showAutoWarning
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'bg-muted text-muted-foreground'
          )}
        >
          {statusBadge}
        </span>
      </div>

      <p className="text-[11px] leading-4 text-muted-foreground" data-network-proxy-node-hint="">
        {hintText}
      </p>

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {!state.isPinned && (
          <button
            type="button"
            disabled={busy}
            data-network-pin-current=""
            onClick={() => {
              setPickerOpen(false)
              onPinCurrent()
            }}
            className="inline-flex items-center gap-1 rounded-md bg-foreground px-2 py-1 text-[11px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <Lock size={11} aria-hidden />
            <span>
              {busy
                ? t('components.rightSidebar.network.nodePinSaving', 'Applying…')
                : t('components.rightSidebar.network.nodePinCurrent', 'Pin current node')}
            </span>
          </button>
        )}

        {canSwitch && (
          <button
            type="button"
            disabled={busy}
            aria-expanded={pickerOpen}
            data-network-switch-node=""
            onClick={() => setPickerOpen((open) => !open)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background/80 px-2 py-1 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <span>{t('components.rightSidebar.network.nodePinSwitch', 'Switch node')}</span>
            <ChevronDown
              size={11}
              className={cn('transition-transform', pickerOpen && 'rotate-180')}
              aria-hidden
            />
          </button>
        )}

        {state.isPinned && (
          <button
            type="button"
            disabled={busy}
            data-network-restore-node=""
            onClick={() => {
              setPickerOpen(false)
              onRestoreOriginal()
            }}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background/80 px-2 py-1 text-[11px] font-medium text-foreground/85 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <RotateCcw size={11} aria-hidden />
            <span>{t('components.rightSidebar.network.nodePinRestore', 'Restore original')}</span>
          </button>
        )}
      </div>

      {pickerOpen && canSwitch && (
        <div
          className="mt-0.5 flex max-h-36 flex-col gap-0.5 overflow-y-auto rounded-md border border-border/70 bg-background p-1 scrollbar-sleek"
          data-network-node-picker=""
        >
          {state.candidateNodes.map((node) => {
            const selected = node === state.currentNode
            return (
              <button
                key={node}
                type="button"
                disabled={busy}
                data-network-node-option={node}
                onClick={() => {
                  setPickerOpen(false)
                  onSelectNode(node)
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] transition-colors hover:bg-accent disabled:opacity-50',
                  selected ? 'bg-accent/70 font-medium text-foreground' : 'text-foreground/85'
                )}
              >
                <span className="min-w-0 truncate">{node}</span>
                {selected && <Check size={12} className="shrink-0 text-emerald-600" aria-hidden />}
              </button>
            )
          })}
        </div>
      )}

      {error && (
        <span role="alert" className="text-[11px] text-destructive" data-network-node-pin-error="">
          {error}
        </span>
      )}
    </div>
  )
}
