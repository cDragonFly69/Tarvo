/** Estimated API-equivalent charges, not a provider invoice. */
export type UsageCostDetails = {
  categoryCostUsd: { input: number; cacheRead: number; cacheWrite: number; output: number }
  cacheSavingsUsd: number
}

export function sumUsageCostDetails(
  values: readonly (UsageCostDetails | undefined)[]
): UsageCostDetails | undefined {
  if (!values.some((value) => value !== undefined)) {
    return undefined
  }
  const result: UsageCostDetails = {
    categoryCostUsd: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 },
    cacheSavingsUsd: 0
  }
  for (const value of values) {
    if (!value) {
      continue
    }
    for (const category of ['input', 'cacheRead', 'cacheWrite', 'output'] as const) {
      result.categoryCostUsd[category] += value.categoryCostUsd[category]
    }
    result.cacheSavingsUsd += value.cacheSavingsUsd
  }
  return result
}

export function usageCostTotal(details: UsageCostDetails | undefined): number | null {
  return details
    ? Object.values(details.categoryCostUsd).reduce((sum, cost) => sum + cost, 0)
    : null
}
