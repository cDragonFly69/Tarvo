import { X } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { NetworkActivityFilter, NetworkActivitySort } from './network-monitor-state'

export function NetworkActivityFilterMenu({
  open,
  toggleRef,
  sortBy,
  filterBy,
  onSortChange,
  onFilterChange,
  onClose
}: {
  open: boolean
  toggleRef: RefObject<HTMLButtonElement | null>
  sortBy: NetworkActivitySort
  filterBy: NetworkActivityFilter
  onSortChange: (sort: NetworkActivitySort) => void
  onFilterChange: (filter: NetworkActivityFilter) => void
  onClose: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        onClose()
      }
    }
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || toggleRef.current?.contains(target)) {
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [open, onClose, toggleRef])

  if (!open) {
    return null
  }

  return (
    <div
      ref={menuRef}
      data-network-activity-filter-menu=""
      className="absolute top-11 right-5 z-20 w-52 rounded-[10px] border border-[var(--network-divider)] bg-[var(--network-surface)] p-2.5 shadow-md @max-[335px]:right-3.5"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11.5px] font-semibold text-[var(--network-text-secondary)]">
          {t('components.rightSidebar.network.sortAndFilter', 'Sort and filter')}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('components.rightSidebar.network.closeSettings', 'Close settings')}
          data-network-activity-filter-close=""
          className="grid size-6 place-items-center rounded-[6px] text-[var(--network-text-secondary)] hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)]"
        >
          <X size={13} aria-hidden />
        </button>
      </div>

      <div className="space-y-2">
        <div>
          <div className="mb-1 text-[11px] text-[var(--network-text-secondary)]">
            {t('components.rightSidebar.network.sortLabel', 'Sort by')}
          </div>
          <div className="flex flex-col gap-0.5">
            {(
              [
                ['default', t('components.rightSidebar.network.sortDefault', 'Default order')],
                ['traffic', t('components.rightSidebar.network.sortTraffic', 'Cumulative traffic')],
                ['latency', t('components.rightSidebar.network.sortLatency', 'Valid latency')]
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                data-network-sort-option={value}
                aria-pressed={sortBy === value}
                onClick={() => onSortChange(value)}
                className={cn(
                  'flex items-center justify-between rounded-[6px] px-2 py-1 text-left text-[12px] transition-colors',
                  sortBy === value
                    ? 'bg-[var(--network-hover)] font-medium text-[var(--network-text-primary)]'
                    : 'text-[var(--network-text-secondary)] hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)]'
                )}
              >
                <span>{label}</span>
                {sortBy === value && (
                  <span className="size-1.5 rounded-full bg-[var(--network-status-ok-dot)]" />
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-[var(--network-divider)] pt-2">
          <div className="mb-1 text-[11px] text-[var(--network-text-secondary)]">
            {t('components.rightSidebar.network.filterLabel', 'Filter')}
          </div>
          <div className="flex flex-col gap-0.5">
            {(
              [
                ['all', t('components.rightSidebar.network.filterAll', 'All apps')],
                ['active', t('components.rightSidebar.network.filterActive', 'Active traffic')],
                [
                  'restricted',
                  t('components.rightSidebar.network.filterRestricted', 'Restricted only')
                ]
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                data-network-filter-option={value}
                aria-pressed={filterBy === value}
                onClick={() => onFilterChange(value)}
                className={cn(
                  'flex items-center justify-between rounded-[6px] px-2 py-1 text-left text-[12px] transition-colors',
                  filterBy === value
                    ? 'bg-[var(--network-hover)] font-medium text-[var(--network-text-primary)]'
                    : 'text-[var(--network-text-secondary)] hover:bg-[var(--network-hover)] hover:text-[var(--network-text-primary)]'
                )}
              >
                <span>{label}</span>
                {filterBy === value && (
                  <span className="size-1.5 rounded-full bg-[var(--network-status-ok-dot)]" />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
