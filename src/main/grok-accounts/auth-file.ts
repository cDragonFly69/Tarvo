import { join } from 'node:path'
import { UntrustedGrokAccountPathError, readRegularFileTextNoFollow } from './grok-credential-file'

/** Identity read from a Grok CLI auth.json without keeping the token in memory longer than needed. */
export type GrokAuthFileIdentity = {
  email: string | null
  userId: string | null
  teamId: string | null
  expiresAtMs: number | null
  tokenFresh: boolean
  fileExists: boolean
}

const TOKEN_SKEW_MS = 5 * 60 * 1000

type GrokAuthEntry = {
  key?: string
  user_id?: string
  email?: string
  team_id?: string
  expires_at?: string
}

function parseExpiresAtMs(iso: string | undefined): number | null {
  if (!iso) {
    return null
  }
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

function isPreferredKey(key: string): boolean {
  return key === 'https://auth.x.ai' || key.startsWith('https://auth.x.ai::')
}

function isTokenFresh(expiresAtMs: number | null): boolean {
  if (expiresAtMs === null) {
    return true
  }
  return expiresAtMs - Date.now() > TOKEN_SKEW_MS
}

export type GrokAuthFileSnapshot =
  | { kind: 'missing' }
  | { kind: 'invalid' }
  | { kind: 'ok'; identity: GrokAuthFileIdentity }

/** Reads identity fields from `home/auth.json`, preferring the default xAI issuer entry. */
export async function readGrokAuthFileIdentity(home: string): Promise<GrokAuthFileSnapshot> {
  const path = join(home, 'auth.json')
  let text: string | null
  try {
    text = await readRegularFileTextNoFollow(path)
  } catch (error) {
    if (error instanceof UntrustedGrokAccountPathError) {
      return { kind: 'invalid' }
    }
    return { kind: 'invalid' }
  }
  if (text === null) {
    return { kind: 'missing' }
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null) {
      return { kind: 'invalid' }
    }
    let best: GrokAuthFileIdentity | null = null
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) {
        continue
      }
      const entry = value as GrokAuthEntry
      if (typeof entry.key !== 'string' || entry.key.length === 0) {
        continue
      }
      const expiresAtMs = parseExpiresAtMs(entry.expires_at)
      const identity: GrokAuthFileIdentity = {
        email: typeof entry.email === 'string' ? entry.email : null,
        userId: typeof entry.user_id === 'string' ? entry.user_id : null,
        teamId: typeof entry.team_id === 'string' ? entry.team_id : null,
        expiresAtMs,
        tokenFresh: isTokenFresh(expiresAtMs),
        fileExists: true
      }
      if (isPreferredKey(key) && identity.tokenFresh) {
        return { kind: 'ok', identity }
      }
      if (isPreferredKey(key) && !best) {
        best = identity
        continue
      }
      if (!best) {
        best = identity
      }
    }
    if (!best) {
      return { kind: 'invalid' }
    }
    return { kind: 'ok', identity: best }
  } catch {
    return { kind: 'invalid' }
  }
}
