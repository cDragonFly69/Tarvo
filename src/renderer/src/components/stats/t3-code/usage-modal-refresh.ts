type ModalRefreshInput = {
  showingLimits: boolean
  data: { refresh: () => void }
  ownerUsage: { refreshRemote?: (() => unknown) | null }
  refreshRateLimits: () => unknown
  setLimitsNow: (value: number) => void
  setRefreshingLimits: (value: boolean) => void
}

export function refreshUsageModalControls({
  showingLimits,
  data,
  ownerUsage,
  refreshRateLimits,
  setLimitsNow,
  setRefreshingLimits
}: ModalRefreshInput): void {
  if (!showingLimits) {
    data.refresh()
    return
  }
  setRefreshingLimits(true)
  void Promise.resolve((ownerUsage.refreshRemote ?? refreshRateLimits)()).finally(() => {
    setLimitsNow(Date.now())
    setRefreshingLimits(false)
  })
}
