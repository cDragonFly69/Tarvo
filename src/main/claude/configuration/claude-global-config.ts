import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolveClaudeGlobalConfigFile } from './claude-folder-trust-file'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'

/** The global config a local Claude child launched with this env reads; null when missing or unreadable. */
export async function readClaudeGlobalConfig(
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform
): Promise<Record<string, unknown> | null> {
  const style = platform === 'win32' ? 'win32' : 'posix'
  const location = {
    env,
    homeDir: (style === 'win32' ? env.USERPROFILE : env.HOME) || homedir(),
    style
  } as const
  const legacyFile = resolveClaudeGlobalConfigFile({ ...location, exists: () => true })
  const configFile = await access(legacyFile).then(
    () => legacyFile,
    () => resolveClaudeGlobalConfigFile({ ...location, exists: () => false })
  )
  try {
    const parsed: unknown = JSON.parse(await readFile(configFile, 'utf8'))
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}
