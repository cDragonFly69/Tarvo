import { useCallback, useEffect, useState } from 'react'

export type AppBundleRestartPrompt = {
  /** A newer build replaced this one on disk; only a restart loads it. */
  pending: boolean
  open: boolean
  setOpen: (open: boolean) => void
}

/** Main repeats the notice on every window focus, so only the first one opens the prompt. */
export function useAppBundleRestartPrompt(): AppBundleRestartPrompt {
  const [prompt, setPrompt] = useState({ pending: false, open: false })

  useEffect(() => {
    const appApi = window.api?.app
    if (!appApi?.onAppBundleUpdated || !appApi?.getAppBundleUpdatedState) {
      return
    }
    let active = true
    const announce = (): void => {
      if (active) {
        setPrompt((current) => (current.pending ? current : { pending: true, open: true }))
      }
    }
    const unsubscribe = appApi.onAppBundleUpdated(announce)
    void appApi.getAppBundleUpdatedState().then((updated) => {
      if (updated) {
        announce()
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const setOpen = useCallback((open: boolean) => setPrompt((current) => ({ ...current, open })), [])
  return { ...prompt, setOpen }
}
