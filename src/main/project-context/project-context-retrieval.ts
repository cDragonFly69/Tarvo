import { identifierShadowTerms } from '../ai-vault-search/storage/session-search-identifier-split'
import type { ProjectContextEntry } from '../../shared/project-context/project-context-contract'

const MAX_QUERY_CHARS = 4096
const MAX_TERMS = 64
const MAX_RECENT_FACTS = 4
const MAX_MATCHES = 32
const PREFERENCE = new RegExp(
  '偏好|习惯|默认使用|以后都|始终使用|\\b(?:i prefer|always use|by default)\\b',
  'i'
)

export function isProjectPreference(text: string): boolean {
  return PREFERENCE.test(text)
}

export function durableMemory(entry: ProjectContextEntry): boolean {
  return (
    entry.reviewedAt !== undefined ||
    (entry.status === 'confirmed' &&
      entry.source.actor === 'user' &&
      isProjectPreference(entry.summary))
  )
}

export function memoryIdentity(entry: ProjectContextEntry): string {
  return JSON.stringify([
    entry.kind,
    entry.summary.trim().replace(/\s+/g, ' '),
    entry.source.digest
  ])
}

function queryTerms(query: string): string[] {
  const text = query.slice(-MAX_QUERY_CHARS)
  const terms = new Set(identifierShadowTerms(text, MAX_TERMS))
  for (const [word] of text
    .toLowerCase()
    .matchAll(/[a-z0-9_./-]{2,}|\p{Script=Han}{2,}|[\p{L}\p{N}]{2,}/gu)) {
    if (/^\p{Script=Han}/u.test(word)) {
      for (let i = 1; i < word.length && terms.size < MAX_TERMS; i++) {
        terms.add(word.slice(i - 1, i + 1))
      }
    } else {
      terms.add(word)
    }
    if (terms.size >= MAX_TERMS) {
      break
    }
  }
  return [...terms]
}

function priority(entry: ProjectContextEntry) {
  if (durableMemory(entry)) {
    return 3
  }
  return entry.status === 'confirmed' ? 2 : entry.status === 'verified' ? 1 : 0
}

export function retrieveProjectMemory(entries: ProjectContextEntry[], query: string) {
  const terms = queryTerms(query)
  const unique = new Map<string, ProjectContextEntry>()
  for (const entry of entries) {
    const key = memoryIdentity(entry)
    const previous = unique.get(key)
    if (
      !previous ||
      priority(entry) > priority(previous) ||
      (priority(entry) === priority(previous) && entry.updatedAt > previous.updatedAt)
    ) {
      unique.set(key, entry)
    }
  }
  const ranked = [...unique.values()]
    .map((entry) => {
      const text = entry.summary.toLowerCase()
      const score = terms.reduce((sum, term) => sum + Number(text.includes(term)), 0)
      const required =
        durableMemory(entry) || (entry.kind === 'constraint' && entry.status === 'confirmed')
      return { entry, score, required, priority: priority(entry) }
    })
    .sort(
      (a, b) =>
        Number(b.score > 0) - Number(a.score > 0) ||
        Number(b.required) - Number(a.required) ||
        b.score - a.score ||
        b.priority - a.priority ||
        b.entry.updatedAt - a.entry.updatedAt
    )
  let recent = 0
  const selected: ProjectContextEntry[] = []
  for (const row of ranked) {
    if (!row.required && !row.score && terms.length > 0) {
      if (row.priority === 0 || recent >= MAX_RECENT_FACTS) {
        continue
      }
      recent++
    }
    selected.push(row.entry)
    if (selected.length === MAX_MATCHES) {
      break
    }
  }
  return selected
}
