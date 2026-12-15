import { fetchWithSessionProxyLogin } from '../../host/electron-proxy-login-fetch'
import type { ChangelogData, ChangelogRelease } from '../../../shared/updater/update-status-types'
import {
  MAIN_RELEASE_REPO,
  getReleaseNotesUrlForVersion,
  normalizeTagToVersion
} from '../../../shared/updater/release-channel'

type GitHubReleaseResponse = {
  tag_name?: string
  name?: string | null
  body?: string | null
  html_url?: string
}

const GITHUB_RELEASES_API_BASE = `https://api.github.com/repos/${MAIN_RELEASE_REPO}/releases`

export async function fetchReleaseNotesForVersion(
  version: string
): Promise<ChangelogRelease | null> {
  const normalized = normalizeTagToVersion(version).trim()
  if (!normalized) {
    return null
  }
  const tag = `v${normalized}`
  try {
    const res = await fetchWithSessionProxyLogin(
      `${GITHUB_RELEASES_API_BASE}/tags/${encodeURIComponent(tag)}`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Tavro-Desktop-Updater'
        },
        signal: AbortSignal.timeout(6000)
      }
    )
    if (!res.ok) {
      return null
    }
    const json = (await res.json()) as GitHubReleaseResponse
    const title =
      typeof json.name === 'string' && json.name.trim().length > 0
        ? json.name.trim()
        : `Tavro ${tag}`
    const description = typeof json.body === 'string' ? json.body.trim() : ''
    const releaseNotesUrl =
      typeof json.html_url === 'string' && json.html_url.trim().length > 0
        ? json.html_url.trim()
        : getReleaseNotesUrlForVersion(normalized)
    return {
      title,
      description,
      releaseNotesUrl
    }
  } catch {
    return null
  }
}

// Electron net.fetch honors app proxy/certificate settings and avoids renderer CORS.
export async function fetchChangelog(
  incomingVersion: string,
  _localVersion: string
): Promise<ChangelogData | null> {
  const release = await fetchReleaseNotesForVersion(incomingVersion)
  if (!release) {
    return null
  }
  return { release, releasesBehind: null }
}
