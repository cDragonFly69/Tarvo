import type { ReactNode } from 'react'
import { SidebarModeBrand } from '@/app-shell/chrome/SidebarModeBrand'

export function CodeModeToolbar({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div data-code-mode-brand-row="" className="flex shrink-0 items-center gap-3 px-2 pt-2 pb-1">
      <SidebarModeBrand />
      {children}
    </div>
  )
}
