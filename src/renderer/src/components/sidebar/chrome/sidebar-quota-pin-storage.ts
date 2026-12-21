import { useCallback, useState } from 'react'

export const PIN_QUOTA_SUMMARY_STORAGE_KEY = 'tavro.sidebar.pin-quota-summary'

export function readPinQuotaSummary(): boolean {
  try {
    return window.localStorage.getItem(PIN_QUOTA_SUMMARY_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function writePinQuotaSummary(pinned: boolean): void {
  try {
    if (pinned) {
      window.localStorage.setItem(PIN_QUOTA_SUMMARY_STORAGE_KEY, '1')
    } else {
      window.localStorage.removeItem(PIN_QUOTA_SUMMARY_STORAGE_KEY)
    }
  } catch {
    // Best-effort persistence when storage is unavailable.
  }
}

export function usePinQuotaSummary(): [boolean, (next: boolean) => void] {
  const [pinned, setPinnedState] = useState<boolean>(() => readPinQuotaSummary())

  const setPinned = useCallback((next: boolean) => {
    writePinQuotaSummary(next)
    setPinnedState(next)
  }, [])

  return [pinned, setPinned]
}
