import {
  rustMatchBrowserPasswordEntries,
  rustRegistrableDomainOf,
  rustToBrowserPasswordOrigin
} from './rust-password-vault-client'

export type BrowserPasswordMatchable = {
  origin: string
  updatedAt: number
  lastUsedAt: number | null
}

export type BrowserPasswordMatches<T> = { exact: T[]; sameSite: T[] }

/** `scheme://host[:port]` of an http(s) URL, as the WHATWG parser serialises it; null otherwise. */
export function toBrowserPasswordOrigin(url: string): string | null {
  return rustToBrowserPasswordOrigin(url)
}

/** eTLD+1 of the origin's host (private suffixes included); IPs and single labels are their own site. */
export function registrableDomainOf(origin: string): string | null {
  return rustRegistrableDomainOf(origin)
}

/** Exact-origin matches, plus same-scheme/same-port entries on the same registrable domain. */
export function matchBrowserPasswordEntries<T extends BrowserPasswordMatchable>(
  entries: readonly T[],
  pageOrigin: string
): BrowserPasswordMatches<T> {
  const indexed = entries.map((entry, idx) => ({
    id: String(idx),
    origin: entry.origin,
    updatedAt: entry.updatedAt,
    lastUsedAt: entry.lastUsedAt
  }))
  const matched = rustMatchBrowserPasswordEntries(indexed, pageOrigin)
  const byId = new Map(entries.map((entry, idx) => [String(idx), entry]))
  const exact: T[] = []
  const sameSite: T[] = []
  for (const id of matched.exactIds) {
    const entry = byId.get(id)
    if (entry) {
      exact.push(entry)
    }
  }
  for (const id of matched.sameSiteIds) {
    const entry = byId.get(id)
    if (entry) {
      sameSite.push(entry)
    }
  }
  return { exact, sameSite }
}
