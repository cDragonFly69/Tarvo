import { isAbsolute, join } from 'node:path'
import { resolveCliCommandAsync } from '../../shell/command-resolution/node-cli-command-async-resolution'
import type { TuiAgent } from '../catalog/tui-agent'

/** Cross-platform install directories for DeepSeek Harness (`dsh`) CLI outside default PATH. */
export function deepSeekHarnessInstallDirectories(
  platform: NodeJS.Platform,
  homePath: string,
  env: Readonly<Record<string, string | undefined>> = process.env
): string[] {
  const dirs = [join(homePath, '.local', 'bin')]
  if (platform === 'darwin') {
    dirs.push(
      join(
        '/Applications',
        'DeepSeek Harness.app',
        'Contents',
        'Resources',
        'runtime',
        'cli',
        'bin'
      ),
      join(
        homePath,
        'Applications',
        'DeepSeek Harness.app',
        'Contents',
        'Resources',
        'runtime',
        'cli',
        'bin'
      )
    )
  } else if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA?.trim() || join(homePath, 'AppData', 'Local')
    dirs.push(
      join(localAppData, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin'),
      join(localAppData, 'DeepSeek Harness', 'bin')
    )
  }
  return dirs
}

type DedicatedCliProbe = {
  readonly id: TuiAgent
  readonly command: string
  readonly installDirectories: (
    platform: NodeJS.Platform,
    homePath: string,
    env: Readonly<Record<string, string | undefined>>
  ) => string[]
}

const DEDICATED_AGENT_CLI_PROBES: readonly DedicatedCliProbe[] = [
  {
    id: 'dsh',
    command: 'dsh',
    installDirectories: deepSeekHarnessInstallDirectories
  }
]

/**
 * Detect agents whose CLI ships inside a dedicated desktop app bundle or installer directory
 * (e.g. DeepSeek Harness.app's `dsh`) even when its companion TUI wrapper is absent from PATH.
 */
export async function detectDedicatedBundleAgentIds(options: {
  enabledIds: ReadonlySet<TuiAgent>
  alreadyDetected: ReadonlySet<string>
  platform?: NodeJS.Platform
  homePath: string
  env?: Readonly<Record<string, string | undefined>>
}): Promise<TuiAgent[]> {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const delimiter = platform === 'win32' ? ';' : ':'
  const found: TuiAgent[] = []
  for (const probe of DEDICATED_AGENT_CLI_PROBES) {
    if (!options.enabledIds.has(probe.id) || options.alreadyDetected.has(probe.id)) {
      continue
    }
    const dirs = probe.installDirectories(platform, options.homePath, env)
    if (dirs.length === 0) {
      continue
    }
    const resolved = await resolveCliCommandAsync(probe.command, {
      platform,
      homePath: options.homePath,
      pathEnv: dirs.join(delimiter)
    }).catch(() => probe.command)
    if (isAbsolute(resolved)) {
      found.push(probe.id)
    }
  }
  return found
}
