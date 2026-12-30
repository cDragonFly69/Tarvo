const OTHER_PRODUCT_ENV_PREFIX = 'ORCA_'

/** A shell opened inside Orca carries ORCA_* values that name Orca's own profile and panes, never Tavro's. */
export function withoutOrcaEnvironment(
  environment: Record<string, string | undefined>
): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(environment).filter(([key]) => !key.startsWith(OTHER_PRODUCT_ENV_PREFIX))
  )
}

export function dropOrcaEnvironment(environment: Record<string, string | undefined>): void {
  for (const key of Object.keys(environment)) {
    if (key.startsWith(OTHER_PRODUCT_ENV_PREFIX)) {
      delete environment[key]
    }
  }
}
