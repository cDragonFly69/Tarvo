export type PendingPostUpdateNotes = {
  version: string
  title?: string
  description?: string
  releaseNotesUrl?: string
}

const LAST_SEEN_VERSION_KEY = 'tavro.lastSeenAppVersion.v1'
const PENDING_POST_UPDATE_NOTES_KEY = 'tavro.pendingPostUpdateNotes.v1'

export function savePendingPostUpdateNotes(notes: PendingPostUpdateNotes): void {
  try {
    window.localStorage.setItem(PENDING_POST_UPDATE_NOTES_KEY, JSON.stringify(notes))
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function readPendingPostUpdateNotes(): PendingPostUpdateNotes | null {
  try {
    const raw = window.localStorage.getItem(PENDING_POST_UPDATE_NOTES_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<PendingPostUpdateNotes> | null
    if (!parsed || typeof parsed.version !== 'string' || !parsed.version.trim()) {
      return null
    }
    return {
      version: parsed.version.trim(),
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
      description: typeof parsed.description === 'string' ? parsed.description : undefined,
      releaseNotesUrl:
        typeof parsed.releaseNotesUrl === 'string' ? parsed.releaseNotesUrl : undefined
    }
  } catch {
    return null
  }
}

export function clearPendingPostUpdateNotes(): void {
  try {
    window.localStorage.removeItem(PENDING_POST_UPDATE_NOTES_KEY)
  } catch {
    // Ignore storage errors.
  }
}

export function readLastSeenAppVersion(): string | null {
  try {
    const value = window.localStorage.getItem(LAST_SEEN_VERSION_KEY)?.trim()
    return value && value.length > 0 ? value : null
  } catch {
    return null
  }
}

export function writeLastSeenAppVersion(version: string): void {
  try {
    const trimmed = version.trim()
    if (trimmed) {
      window.localStorage.setItem(LAST_SEEN_VERSION_KEY, trimmed)
    }
  } catch {
    // Ignore storage errors.
  }
}
