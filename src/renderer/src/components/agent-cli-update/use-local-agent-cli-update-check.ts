import { useEffect } from 'react'
import { useAppStore } from '@/store/index'

const LOCAL_TARGET = { kind: 'local' } as const
// Defer background CLI update probes past initial launch so they do not spike startup memory/CPU.
const STARTUP_CHECK_DELAY_MS = 15_000
const PERIODIC_CHECK_INTERVAL_MS = 60 * 60_000

/** Checks this computer's CLIs shortly after launch and hourly thereafter so new releases surface automatically. */
export function useLocalAgentCliUpdateCheck(): void {
  const checkAgentCliUpdates = useAppStore((s) => s.checkAgentCliUpdates)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkAgentCliUpdates(LOCAL_TARGET)
    }, STARTUP_CHECK_DELAY_MS)
    const interval = window.setInterval(() => {
      void checkAgentCliUpdates(LOCAL_TARGET)
    }, PERIODIC_CHECK_INTERVAL_MS)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(interval)
    }
  }, [checkAgentCliUpdates])
}
