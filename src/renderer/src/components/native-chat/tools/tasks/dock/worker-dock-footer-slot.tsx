import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

type WorkerDockFooterSlot = {
  target: HTMLElement | null
  register: (element: HTMLElement | null) => void
}

const WorkerDockFooterSlotContext = createContext<WorkerDockFooterSlot | null>(null)

export function WorkerDockFooterSlotProvider({
  children
}: {
  children: ReactNode
}): React.JSX.Element {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const register = useCallback((element: HTMLElement | null) => setTarget(element), [])
  const value = useMemo(() => ({ target, register }), [target, register])
  return (
    <WorkerDockFooterSlotContext.Provider value={value}>
      {children}
    </WorkerDockFooterSlotContext.Provider>
  )
}

/** Footer element the collapsed worker chip portals into; null where no footer slot is mounted. */
export function useWorkerDockFooterSlotTarget(): HTMLElement | null {
  return useContext(WorkerDockFooterSlotContext)?.target ?? null
}

/** Inline slot in the composer footer that hosts the collapsed workers chip. */
export function WorkerDockFooterSlot(): React.JSX.Element | null {
  const slot = useContext(WorkerDockFooterSlotContext)
  const register = slot?.register
  const attach = useCallback((element: HTMLElement | null) => register?.(element), [register])
  if (!slot) {
    return null
  }
  return (
    <span
      ref={attach}
      data-composer-workers-slot=""
      className="inline-flex min-w-0 shrink-0 items-center empty:hidden"
    />
  )
}
