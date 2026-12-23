/** Active Grok account home readers use; null when the host's own ~/.grok login is selected. */
let activeGrokHomeResolver: (() => string | null) | null = null
let fallbackGrokHome: string | null = null

/** The account service registers a resolver that reads the saved selection live. */
export function setActiveGrokAuthHomeResolver(resolver: (() => string | null) | null): void {
  activeGrokHomeResolver = resolver
}

export function setActiveGrokAuthHome(home: string | null): void {
  fallbackGrokHome = home
}

export function getActiveGrokAuthHome(): string | null {
  try {
    if (activeGrokHomeResolver) {
      return activeGrokHomeResolver()
    }
  } catch {
    // An unreadable selection falls back to the last published home.
  }
  return fallbackGrokHome
}
