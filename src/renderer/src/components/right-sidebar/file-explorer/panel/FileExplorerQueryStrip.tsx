import React, { useRef } from 'react'
import { Search } from 'lucide-react'
import { flushSync } from 'react-dom'
import { FileExplorerViewSwitch } from './FileExplorerViewSwitch'
import type { RightSidebarExplorerView } from '../../../../../../shared/ui-chrome/ui-chrome-types'

type FileExplorerQueryStripProps = {
  view: RightSidebarExplorerView
  onSelectView: (view: RightSidebarExplorerView) => void
  children: React.ReactNode
}

export function FileExplorerQueryStrip({
  view,
  onSelectView,
  children
}: FileExplorerQueryStripProps): React.JSX.Element {
  const stripRef = useRef<HTMLDivElement>(null)
  const focusedQuery = (): HTMLInputElement | null =>
    stripRef.current?.querySelector<HTMLInputElement>('[data-explorer-query-input]:focus') ?? null

  const handleSelectView = (nextView: RightSidebarExplorerView): void => {
    if (!focusedQuery()) {
      onSelectView(nextView)
      return
    }

    // Commit visibility before focusing the other mounted query field.
    flushSync(() => onSelectView(nextView))
    stripRef.current
      ?.querySelector<HTMLInputElement>(`[data-explorer-query-input="${nextView}"]`)
      ?.focus({ preventScroll: true })
  }

  return (
    <div
      ref={stripRef}
      className="mx-2 mb-1 flex min-h-7 shrink-0 items-center gap-1.5 rounded-md border border-border bg-background pl-2 pr-0.5 focus-within:border-ring"
      data-ignore-file-explorer-keys="true"
      onPointerDownCapture={(event) => {
        if (
          event.button === 0 &&
          event.target instanceof Element &&
          event.target.closest('[data-slot="toggle-group"]') &&
          focusedQuery()
        ) {
          event.preventDefault()
        }
      }}
    >
      <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">{children}</div>
      <FileExplorerViewSwitch view={view} onSelectView={handleSelectView} />
    </div>
  )
}
