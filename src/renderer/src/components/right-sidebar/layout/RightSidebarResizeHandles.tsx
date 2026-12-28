import React from 'react'
import { cn } from '@/lib/class-names'

type CollapsedEdgeProps = {
  isResizing: boolean
  label: string
  onResizeStart: (event: React.MouseEvent) => void
}

export function RightSidebarCollapsedEdgeHandle({
  isResizing,
  label,
  onResizeStart
}: CollapsedEdgeProps): React.JSX.Element {
  return (
    <>
      <div
        data-right-sidebar-collapsed-edge=""
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        className={cn(
          'peer absolute right-0 top-(--app-header-height) bottom-0 z-20 w-[6px] cursor-col-resize',
          isResizing && 'bg-ring/10'
        )}
        onMouseDown={onResizeStart}
      />
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute right-0 top-(--app-header-height) bottom-0 z-20 w-[2px] bg-transparent transition-colors peer-hover:bg-ring/50 peer-active:bg-ring',
          isResizing && 'bg-ring'
        )}
      />
    </>
  )
}

type OpenResizeHandleProps = {
  handleRef: React.RefObject<HTMLDivElement | null>
  isResizing: boolean
  label: string
  onResizeStart: (event: React.MouseEvent) => void
  onResetWidth: () => void
}

export function RightSidebarOpenResizeHandle({
  handleRef,
  isResizing,
  label,
  onResizeStart,
  onResetWidth
}: OpenResizeHandleProps): React.JSX.Element {
  return (
    <>
      <div
        ref={handleRef}
        data-right-sidebar-resize-handle=""
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        className={cn(
          'peer absolute -left-[5px] top-0 z-20 h-full w-[10px] cursor-col-resize',
          isResizing && 'bg-ring/10'
        )}
        onMouseDown={onResizeStart}
        onDoubleClick={onResetWidth}
      />
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute left-0 top-0 z-20 h-full w-[2px] bg-transparent transition-colors peer-hover:bg-ring/50 peer-data-[gutter-hover]:bg-ring/50 peer-active:bg-ring',
          isResizing && 'bg-ring'
        )}
      />
    </>
  )
}
