import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readClaudeLaunchSettings } from '../network/managed/claude-network-environment'
import { CLAUDE_ROUTE_ENV } from './cc-switch-claude-launch'
import { protocolObject } from './protocol/model-protocol-types'

/** Pin this launch above CC Switch's user settings without modifying the user's files. */
export async function createCcSwitchClaudeSettings(input: {
  env: Record<string, string>
  cwd: string
  settings?: unknown
  args?: readonly string[]
  official: boolean
}): Promise<{ path: string; dispose: () => Promise<void> }> {
  const flagSettings: Record<string, unknown>[] = []
  for (const [index, arg] of (input.args ?? []).entries()) {
    if (arg === '--settings' && input.args?.[index + 1]) {
      flagSettings.push(await readClaudeLaunchSettings(input.args[index + 1]!, input.cwd))
    } else if (arg.startsWith('--settings=')) {
      flagSettings.push(await readClaudeLaunchSettings(arg.slice('--settings='.length), input.cwd))
    }
  }
  if (input.settings !== undefined) {
    flagSettings.push(
      typeof input.settings === 'string'
        ? await readClaudeLaunchSettings(input.settings, input.cwd)
        : await readClaudeLaunchSettings(JSON.stringify(input.settings), input.cwd)
    )
  }
  // Claude accepts one --settings layer; refuse ambiguous flags instead of losing hooks/permissions.
  if (flagSettings.length > 1) {
    throw new Error(
      'Multiple Claude --settings overrides conflict. Keep one settings source for this API route.'
    )
  }
  const original = flagSettings[0] ?? {}
  const routeEnv = Object.fromEntries(
    [...CLAUDE_ROUTE_ENV]
      .filter((name) => name !== 'CLAUDE_CONFIG_DIR')
      .map((name) => [name, input.env[name] ?? ''])
  )
  const settings = {
    ...original,
    env: { ...protocolObject(original.env ?? {}), ...routeEnv },
    apiKeyHelper: '',
    forceLoginMethod: input.official ? 'claudeai' : 'console',
    model: input.env.ANTHROPIC_MODEL
  }
  const directory = await mkdtemp(join(tmpdir(), 'tavro-claude-route-'))
  const dispose = (): Promise<void> => rm(directory, { recursive: true, force: true })
  try {
    await chmod(directory, 0o700)
    const path = join(directory, 'settings.json')
    await writeFile(path, JSON.stringify(settings), { mode: 0o600, flag: 'wx' })
    return { path, dispose }
  } catch (error) {
    await dispose()
    throw error
  }
}
