// Narrows the signed-in active account into a VM-isolated profile: only the active account's auth
// files are copied (never other accounts, never unrelated host files). The container's HOME is the
// bound profile, so every agent looks for its login under those minimal paths.

import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { claudeKeychainService } from '../../../claude-accounts/runtime-auth/keychain'
import { readKeychainPassword } from '../../../macos-keychain/generic-password'

const AGY_TOKEN = 'antigravity-oauth-token'
const AGY_UNIFIED_TOKEN = 'antigravity-oauth-token-unified'
const AGY_SESSION_FLAG = 'antigravity-oauth-token-unified-session'
const AGY_SETTINGS = 'settings.json'
const CLAUDE_CREDENTIALS = '.credentials.json'
const CLAUDE_CONFIG = '.claude.json'
const CODEX_AUTH = 'auth.json'
const MAX_CREDENTIAL_BYTES = 1024 * 1024

export type ShieldCredentialSyncResult = {
  copied: string[]
  skipped: string[]
}

export type ShieldCredentialSyncOptions = {
  /** Explicit source account directory (managed Claude/Codex homes); defaults to host home dot-dir. */
  sourceHome?: string
  hostHome?: string
}

function hostHomeDir(explicit?: string): string {
  return explicit || process.env.HOME || process.env.USERPROFILE || homedir()
}

async function readOptional(file: string): Promise<Buffer | null> {
  try {
    const data = await readFile(file)
    return data.byteLength <= MAX_CREDENTIAL_BYTES ? data : null
  } catch {
    return null
  }
}

/** Replace the target in place; 0600 in the start state survives the write regardless of umask. */
async function writePrivate(target: string, data: Buffer): Promise<void> {
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  await writeFile(target, data, { mode: 0o600 })
  await chmod(target, 0o600)
}

async function copyIfPresent(
  source: string,
  target: string,
  result: ShieldCredentialSyncResult
): Promise<void> {
  const data = await readOptional(source)
  if (!data) {
    result.skipped.push(target)
    return
  }
  await writePrivate(target, data)
  if (!result.copied.includes(target)) {
    result.copied.push(target)
  }
}

async function copyClaudeKeychainCredential(
  profileDir: string,
  result: ShieldCredentialSyncResult
): Promise<void> {
  if (process.platform !== 'darwin') {
    return
  }
  let raw: string | null = null
  try {
    const account = process.env.USER || process.env.LOGNAME || ''
    if (!account) {
      return
    }
    raw = await readKeychainPassword(claudeKeychainService(), account)
  } catch {
    raw = null
  }
  if (!raw) {
    return
  }
  const target = join(profileDir, CLAUDE_CREDENTIALS)
  await writePrivate(target, Buffer.from(raw, 'utf8'))
  if (!result.copied.includes(target)) {
    result.copied.push(target)
  }
}

/**
 * Sync the active account's sign-in state into an isolation profile directory.
 * `agent` is one of claude | codex | antigravity (unknown agents sync nothing).
 */
export async function syncShieldVmCredentials(
  agent: string,
  profileDir: string,
  options: ShieldCredentialSyncOptions = {}
): Promise<ShieldCredentialSyncResult> {
  const result: ShieldCredentialSyncResult = { copied: [], skipped: [] }
  const home = hostHomeDir(options.hostHome)
  switch (agent) {
    case 'antigravity': {
      // agy reads its own login from ~/.gemini/antigravity-cli and its settings.json (model
      // choice) from the same folder; GEMINI_HOME is not honoured by agy.
      const sourceCli = join(home, '.gemini', 'antigravity-cli')
      const targetGemini = join(profileDir, '.gemini')
      await copyIfPresent(
        join(sourceCli, AGY_TOKEN),
        join(targetGemini, 'antigravity-cli', AGY_TOKEN),
        result
      )
      await copyIfPresent(
        join(sourceCli, AGY_UNIFIED_TOKEN),
        join(targetGemini, 'antigravity-cli', AGY_UNIFIED_TOKEN),
        result
      )
      await copyIfPresent(
        join(sourceCli, AGY_SESSION_FLAG),
        join(targetGemini, 'antigravity-cli', AGY_SESSION_FLAG),
        result
      )
      await copyIfPresent(
        join(sourceCli, AGY_SETTINGS),
        join(targetGemini, 'antigravity-cli', AGY_SETTINGS),
        result
      )
      await copyIfPresent(
        join(home, '.gemini', 'settings.json'),
        join(targetGemini, 'settings.json'),
        result
      )
      break
    }
    case 'claude': {
      const source = options.sourceHome || join(home, '.claude')
      await copyIfPresent(
        join(source, CLAUDE_CREDENTIALS),
        join(profileDir, CLAUDE_CREDENTIALS),
        result
      )
      await copyIfPresent(join(source, CLAUDE_CONFIG), join(profileDir, CLAUDE_CONFIG), result)
      if (!result.copied.some((file) => file.endsWith(CLAUDE_CREDENTIALS))) {
        await copyClaudeKeychainCredential(profileDir, result)
      }
      break
    }
    case 'codex': {
      // Only auth.json: the host config.toml carries app-side settings
      // (e.g. service_tier = "default") that Codex CLI rejects, a broken launch.
      const source = options.sourceHome || join(home, '.codex')
      await copyIfPresent(join(source, CODEX_AUTH), join(profileDir, CODEX_AUTH), result)
      break
    }
    default:
      break
  }
  return result
}
