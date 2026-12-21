import type { RefObject } from 'react'
import { WorkerDockCardFooter } from './WorkerDockCardFooter'
import { WorkerDockRow, type WorkerDockRowView } from './WorkerDockRow'
import {
  workerDockRowKeyTarget,
  workerDockScrollAnchorAt,
  type WorkerDockScrollAnchor
} from './worker-dock-scroll-anchor'

export function WorkerDockExpandedPanel({
  id,
  label,
  budget,
  fade,
  viewportRef,
  small,
  totalSize,
  measureRow,
  visibleItems,
  identities,
  rows,
  mixed,
  visible,
  pending,
  onOpen,
  onAction,
  anchorRef,
  virtualItems,
  onHold,
  onVisibleWindow,
  onRefade,
  focusRow,
  pillRef,
  emptyNote,
  clearable,
  clearing,
  onClearAll
}: {
  id: string
  label: string
  budget: number
  fade?: string
  viewportRef: RefObject<HTMLDivElement | null>
  small: boolean
  totalSize: number
  measureRow?: (element: HTMLDivElement | null) => void
  visibleItems: readonly { index: number; start: number }[]
  identities: readonly { id: string }[]
  rows: ReadonlyMap<string, WorkerDockRowView>
  mixed: boolean
  visible: boolean
  pending: ReadonlySet<string>
  onOpen: (row: WorkerDockRowView, opener: HTMLElement) => void
  onAction: (row: WorkerDockRowView, action: 'stop' | 'clear') => void
  anchorRef: RefObject<WorkerDockScrollAnchor | null>
  virtualItems: readonly { index: number; start: number; end: number }[]
  onHold: () => void
  onVisibleWindow: () => void
  onRefade: () => void
  focusRow: (index: number) => void
  pillRef: RefObject<HTMLButtonElement | null>
  emptyNote: string | null
  clearable: number
  clearing: boolean
  onClearAll: () => void
}): React.JSX.Element {
  return (
    <>
      <div
        ref={viewportRef}
        id={id}
        role="region"
        aria-label={label}
        className="scrollbar-sleek min-h-0 overflow-y-auto overscroll-contain"
        style={{ maxHeight: budget, maskImage: fade }}
        onScroll={(event) => {
          anchorRef.current =
            workerDockScrollAnchorAt(
              event.currentTarget,
              small ? null : virtualItems,
              identities
            ) ?? anchorRef.current
          onHold()
          onVisibleWindow()
          onRefade()
        }}
        onKeyDown={(event) => {
          const row =
            event.target instanceof Element
              ? event.target.closest<HTMLElement>('[data-worker-dock-row]')
              : null
          const index = identities.findIndex((item) => item.id === row?.dataset.workerDockRow)
          const next =
            index === -1 ? null : workerDockRowKeyTarget(event.key, index, identities.length)
          if (next === null) {
            return
          }
          event.preventDefault()
          // The header sits above the first row, so moving up past it lands there.
          if (event.key === 'ArrowUp' && index === 0) {
            pillRef.current?.focus()
          } else {
            focusRow(Math.min(next, identities.length - 1))
          }
        }}
      >
        <div style={{ height: small ? 'auto' : totalSize, position: 'relative' }}>
          {visibleItems.map((item) => {
            const identity = identities[item.index]
            const row = rows.get(identity.id)
            return (
              <div
                key={identity.id}
                data-index={item.index}
                ref={small ? undefined : measureRow}
                style={{
                  position: small ? 'relative' : 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: small ? undefined : `translateY(${item.start}px)`
                }}
              >
                {/* One component either way, so focus on a loading row survives its details arriving. */}
                <WorkerDockRow
                  id={identity.id}
                  row={row}
                  mixed={mixed}
                  visible={visible}
                  pending={row ? pending.has(row.id) : false}
                  onOpen={onOpen}
                  onAction={onAction}
                />
              </div>
            )
          })}
        </div>
        {emptyNote ? (
          <p className="flex h-[30px] items-center px-2 text-xs text-muted-foreground">
            {emptyNote}
          </p>
        ) : null}
      </div>
      <WorkerDockCardFooter clearable={clearable} clearing={clearing} onClearAll={onClearAll} />
    </>
  )
}
