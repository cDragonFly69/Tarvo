export type EffortSliderSelectionLevel = {
  value: string
  label: string
  shortLabel?: string
}

function findLevelIndex(
  levels: readonly EffortSliderSelectionLevel[],
  value: string | undefined
): number {
  if (value === undefined) {
    return -1
  }
  const exact = levels.findIndex((level) => level.value === value)
  if (exact !== -1) {
    return exact
  }
  const key = value.trim().toLowerCase()
  return key ? levels.findIndex((level) => level.value.trim().toLowerCase() === key) : -1
}

function fallbackLevelIndex(levels: readonly EffortSliderSelectionLevel[]): number {
  const defaultIndex = levels.findIndex((level) => level.value === 'default')
  return defaultIndex !== -1 ? defaultIndex : 0
}

export function formatEffortSliderLevelLabel(
  level: EffortSliderSelectionLevel | undefined,
  fallback?: string
): string {
  return (
    level?.label?.trim() ||
    level?.shortLabel?.trim() ||
    level?.value?.trim() ||
    fallback?.trim() ||
    '—'
  )
}

export function resolveEffortSliderSelection(
  levels: readonly EffortSliderSelectionLevel[],
  value: string | undefined
): { confirmed: number; shownValue: string } {
  const matched = findLevelIndex(levels, value)
  const blank = value === undefined || value.trim() === ''
  const confirmed =
    matched !== -1 ? matched : blank && levels.length > 0 ? fallbackLevelIndex(levels) : -1
  const current = levels[confirmed]
  const shownValue = formatEffortSliderLevelLabel(current, value)
  return { confirmed, shownValue }
}
