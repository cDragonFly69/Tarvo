import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const SAFE_SEGMENT_RE = /[^a-zA-Z0-9._-]/g

export function sanitizeShieldSegment(raw: string, fallback = 'default'): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    return fallback
  }
  const replaced = trimmed.replace(SAFE_SEGMENT_RE, '_').replace(/^\.+/, '_')
  const clean = replaced || fallback
  if (clean === trimmed && clean.length <= 64) {
    return clean
  }
  const digest = createHash('sha256').update(trimmed).digest('hex').slice(0, 8)
  return `${clean.slice(0, 48)}-${digest}`
}

export function resolveShieldAccountProfileDir(
  userDataDir: string,
  agent: string,
  accountKey: string
): string {
  return join(
    userDataDir,
    'shield-profiles',
    sanitizeShieldSegment(agent, 'agent'),
    sanitizeShieldSegment(accountKey, 'default')
  )
}

export async function ensureShieldAccountProfileDir(
  userDataDir: string,
  agent: string,
  accountKey: string
): Promise<string> {
  const dir = resolveShieldAccountProfileDir(userDataDir, agent, accountKey)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  return dir
}

export function shieldAccountHomeEnv(agent: string, profileDir: string): Record<string, string> {
  switch (agent) {
    case 'claude':
      return { CLAUDE_CONFIG_DIR: profileDir }
    case 'codex':
      return { CODEX_HOME: profileDir }
    case 'antigravity':
      return { ANTIGRAVITY_HOME: profileDir }
    case 'dsh':
      return { DSH_HOME: profileDir }
    case 'grok':
      return {
        GROK_HOME: profileDir,
        XDG_CONFIG_HOME: profileDir,
        XDG_DATA_HOME: profileDir,
        XDG_CACHE_HOME: profileDir
      }
    default:
      return { XDG_CONFIG_HOME: profileDir }
  }
}
