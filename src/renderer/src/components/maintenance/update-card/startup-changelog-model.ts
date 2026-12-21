import type { ChangelogRelease } from '../../../../../shared/updater/update-status-types'
import { normalizeTagToVersion } from '../../../../../shared/updater/release-channel'
import {
  DEFAULT_LOCAL_CHANGELOG_VERSION,
  LOCAL_CHANGELOG_BATCHES,
  type ChangelogEntry,
  type ChangelogGroupKind
} from '@/data/local-changelog'

export type StartupChangelogGroup = {
  kind: ChangelogGroupKind | 'release'
  title: string
  entries: readonly ChangelogEntry[]
}

export type StartupChangelogBatch = {
  id: string
  date: string
  version: string
  title: string
  summary: string
  groups: readonly StartupChangelogGroup[]
  source: 'remote' | 'local'
  releaseNotesUrl?: string
}

const LOCAL_BUILD_SUFFIX = /-local\.[0-9a-z.-]+$/i

export function isLocalBuildVersion(version: string): boolean {
  return LOCAL_BUILD_SUFFIX.test(normalizeTagToVersion(version).trim())
}

export function baseVersionOf(version: string): string {
  const normalized = normalizeTagToVersion(version).trim()
  const base = normalized.replace(LOCAL_BUILD_SUFFIX, '')
  return base || DEFAULT_LOCAL_CHANGELOG_VERSION
}

export function localBuildBadge(version: string): string | null {
  const normalized = normalizeTagToVersion(version).trim()
  const suffix = LOCAL_BUILD_SUFFIX.exec(normalized)?.[0]
  if (!suffix) {
    return null
  }
  const stamp = /^local\.\d+\.([0-9a-z]+)$/i.exec(suffix.slice(1))
  return stamp?.[1] ? stamp[1].slice(0, 7) : suffix.slice(1, 15)
}

export function parseChangelogEntries(description: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  for (const rawLine of description.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed || /^#{1,6}\s+/.test(trimmed) || /^[-*_]{3,}$/.test(trimmed)) {
      continue
    }
    const cleaned = trimmed.replace(/^(?:[-*•+]|\d+\.)\s+/, '').trim()
    if (!cleaned) {
      continue
    }
    const boldLead = /^\*\*([^*]+)\*\*\s*[:：\-—]?\s*(.+)$/.exec(cleaned)
    if (boldLead?.[1] && boldLead[2]) {
      entries.push({ lead: boldLead[1].trim(), text: boldLead[2].trim() })
      continue
    }
    const plain = cleaned.replaceAll('**', '').trim()
    const colonLead = /^([^:：]{2,28})[:：]\s*(.+)$/.exec(plain)
    if (colonLead?.[1] && colonLead[2]) {
      entries.push({ lead: colonLead[1].trim(), text: colonLead[2].trim() })
      continue
    }
    entries.push({ text: plain })
  }
  return entries
}

/** Built-in history plus any parsed remote release notes, which lead the list. */
export function buildStartupChangelogBatches(input: {
  currentVersion: string | null
  remoteRelease: ChangelogRelease | null
}): readonly StartupChangelogBatch[] {
  const versionLabel = input.currentVersion?.trim()
    ? baseVersionOf(input.currentVersion)
    : DEFAULT_LOCAL_CHANGELOG_VERSION
  const batches: StartupChangelogBatch[] = []
  const remoteEntries = input.remoteRelease?.description
    ? parseChangelogEntries(input.remoteRelease.description)
    : []
  if (remoteEntries.length > 0) {
    batches.push({
      id: `remote:${versionLabel}`,
      date: '',
      version: versionLabel,
      title: input.remoteRelease?.title?.trim() || `Tavro v${versionLabel}`,
      summary: '',
      groups: [{ kind: 'release', title: '最新发布', entries: remoteEntries }],
      source: 'remote',
      releaseNotesUrl: input.remoteRelease?.releaseNotesUrl?.trim() || undefined
    })
  }
  for (const batch of LOCAL_CHANGELOG_BATCHES) {
    batches.push({ ...batch, source: 'local' })
  }
  return batches
}
