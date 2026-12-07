// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.
import type { ComponentPropsWithoutRef } from 'react'

import { cn } from '@/lib/class-names'

export type WorkspacePageWidth = 'readable' | 'wide' | 'expanded' | 'full'

const WIDTH_CLASS: Record<WorkspacePageWidth, string> = {
  readable: 'max-w-4xl',
  wide: 'max-w-5xl',
  expanded: 'max-w-6xl',
  full: 'max-w-none'
}

export function WorkspacePageContainer({
  width = 'readable',
  className,
  ...props
}: ComponentPropsWithoutRef<'div'> & { readonly width?: WorkspacePageWidth }) {
  return (
    <div
      className={cn(
        'mx-auto flex w-full flex-col gap-6 px-5 pt-6 pb-12 sm:px-6',
        WIDTH_CLASS[width],
        className
      )}
      {...props}
    />
  )
}
