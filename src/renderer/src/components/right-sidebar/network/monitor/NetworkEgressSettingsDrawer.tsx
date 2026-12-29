import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { NetworkStrictProxyControl } from './NetworkStrictProxyControl'

export function NetworkEgressSettingsDrawer({
  open,
  toggleRef,
  onClose,
  fallbackLabel,
  claudeGuardControl,
  strictProxyEnabled,
  strictProxyUrl,
  strictProxyBusy,
  strictProxyError,
  onToggleStrictProxy,
  onSaveStrictProxyUrl,
  residueCleaner
}: {
  open: boolean
  toggleRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  fallbackLabel: string
  claudeGuardControl?: ReactNode
  strictProxyEnabled?: boolean
  strictProxyUrl?: string
  strictProxyBusy?: boolean
  strictProxyError?: string | null
  onToggleStrictProxy?: (enabled: boolean) => void
  onSaveStrictProxyUrl?: (url: string) => void
  residueCleaner?: ReactNode
}): React.JSX.Element | null {
  const t = useTranslate()
  const drawerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node
      if (drawerRef.current?.contains(target) || toggleRef.current?.contains(target)) {
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [open, onClose, toggleRef])

  if (!open) {
    return null
  }

  return (
    <div
      ref={drawerRef}
      className="flex flex-col gap-2.5 border-t border-border px-3.5 py-2"
      data-network-settings-panel=""
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">
          {t('components.rightSidebar.network.settings', 'Settings')}
        </span>
        <button
          type="button"
          onClick={onClose}
          data-network-settings-close=""
          aria-label={t('components.rightSidebar.network.closeSettings', 'Close settings')}
          className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X size={14} aria-hidden />
        </button>
      </div>
      {claudeGuardControl}
      {onToggleStrictProxy && (
        <NetworkStrictProxyControl
          enabled={Boolean(strictProxyEnabled)}
          proxyUrl={strictProxyUrl ?? ''}
          fallbackLabel={fallbackLabel}
          busy={strictProxyBusy}
          error={strictProxyError}
          onToggle={onToggleStrictProxy}
          onSaveUrl={onSaveStrictProxyUrl}
        />
      )}
      {residueCleaner}
    </div>
  )
}
