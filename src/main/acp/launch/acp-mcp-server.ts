import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { resolveCliCommandAsync } from '../../../shared/shell/command-resolution/node-cli-command-async-resolution'
import type { ResolveCommandOptions } from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import { resolveInstalledCuaDriverBinary } from '../../mcp-servers/cua-driver-command-resolution'
import type { McpServer } from '../generated/acp-protocol.generated'

/** An MCP server as a bot or an agent's config file names it. */
export type AcpMcpServerSource =
  | {
      name: string
      url: string
      transport?: 'http' | 'sse'
      headers?: Readonly<Record<string, string>>
    }
  | {
      name: string
      command: string
      args: readonly string[]
      env?: Readonly<Record<string, string>>
    }

const pairs = (record: Readonly<Record<string, string>> | undefined) =>
  Object.entries(record ?? {}).map(([name, value]) => ({ name, value }))

export function acpMcpServer(server: AcpMcpServerSource): McpServer {
  return 'url' in server
    ? {
        type: server.transport ?? 'http',
        name: server.name,
        url: server.url,
        headers: pairs(server.headers)
      }
    : { name: server.name, command: server.command, args: [...server.args], env: pairs(server.env) }
}

type StdioMcpServer = Extract<McpServer, { command: string }>

function isStdioMcpServer(server: McpServer): server is StdioMcpServer {
  return (
    !('type' in server && server.type !== undefined) &&
    typeof server.command === 'string' &&
    Array.isArray(server.args) &&
    Array.isArray(server.env)
  )
}

function commonPosixPathDirectories(platform: NodeJS.Platform, home: string): string[] {
  if (platform === 'win32') {
    return []
  }
  const directories: string[] = []
  if (platform === 'darwin') {
    directories.push('/opt/homebrew/bin', '/opt/homebrew/sbin')
  }
  directories.push(
    '/usr/local/bin',
    '/usr/local/sbin',
    posix.join(home, '.local', 'bin'),
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin'
  )
  return directories
}

function serverPathEnv(
  server: StdioMcpServer,
  baseEnv: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  home: string
): string | undefined {
  const sep = platform === 'win32' ? ';' : ':'
  const override = server.env.find((entry) => entry.name === 'PATH' || entry.name === 'Path')?.value
  const base = baseEnv.PATH ?? baseEnv.Path
  const inherited = process.env.PATH ?? process.env.Path
  const seen = new Set<string>()
  const entries: string[] = []
  const add = (dir: string) => {
    const trimmed = dir.trim()
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed)
      entries.push(trimmed)
    }
  }
  for (const raw of [override, base, inherited]) {
    if (!raw) {
      continue
    }
    for (const part of raw.split(sep)) {
      add(part)
    }
  }
  for (const dir of commonPosixPathDirectories(platform, home)) {
    add(dir)
  }
  return entries.length > 0 ? entries.join(sep) : undefined
}

function expandTildeCommand(
  command: string,
  home: string,
  pathImpl: typeof posix | typeof win32
): string | null {
  if (!command.startsWith('~')) {
    return command
  }
  if (/^~[/\\][^/\\]/.test(command)) {
    return pathImpl.resolve(home, command.slice(2))
  }
  return null
}

/**
 * ACP requires stdio MCP server commands to be absolute paths (strictly enforced by e.g. `dsh`).
 * Expand `~/`, resolve bare/relative commands against effective PATH or cwd, and skip any
 * unresolvable stdio server with a warning so one broken MCP entry never blocks the entire chat.
 */
export async function resolveAcpMcpServerCommands(
  servers: readonly McpServer[],
  options: {
    env: Readonly<Record<string, string | undefined>>
    cwd: string
    homeDir?: string
    platform?: NodeJS.Platform
    resolveCommand?: (command: string, opts: ResolveCommandOptions) => Promise<string>
    resolveCuaDriver?: (command: string) => Promise<string | null>
    onWarn?: (message: string) => void
  }
): Promise<McpServer[]> {
  const platform = options.platform ?? process.platform
  const home = options.homeDir ?? homedir()
  const pathImpl = platform === 'win32' ? win32 : posix
  const lookup = options.resolveCommand ?? resolveCliCommandAsync
  const cuaLookup =
    options.resolveCuaDriver ??
    ((command: string) => resolveInstalledCuaDriverBinary(command, { platform, homeDir: home }))
  const warn = options.onWarn ?? ((message: string) => console.warn(message))

  const resolvedServers = await Promise.all(
    servers.map(async (server): Promise<McpServer | null> => {
      if (!isStdioMcpServer(server)) {
        return server
      }
      const trimmed = server.command.trim()
      if (!trimmed) {
        warn(`[acp-mcp] Skipping stdio MCP server "${server.name}": command is empty`)
        return null
      }
      const expanded = expandTildeCommand(trimmed, home, pathImpl)
      if (expanded === null) {
        warn(`[acp-mcp] Skipping stdio MCP server "${server.name}": unsupported home path`)
        return null
      }
      if (pathImpl.isAbsolute(expanded)) {
        return expanded === server.command ? server : { ...server, command: expanded }
      }
      if (expanded.includes('/') || expanded.includes('\\')) {
        const resolvedPath = pathImpl.resolve(options.cwd, expanded)
        if (pathImpl.isAbsolute(resolvedPath)) {
          return { ...server, command: resolvedPath }
        }
      }
      const resolved = await lookup(expanded, {
        pathEnv: serverPathEnv(server, options.env, platform, home),
        platform,
        homePath: home
      }).catch(() => expanded)
      if (pathImpl.isAbsolute(resolved)) {
        return { ...server, command: resolved }
      }
      const installedCua = await cuaLookup(expanded).catch(() => null)
      if (installedCua && pathImpl.isAbsolute(installedCua)) {
        return { ...server, command: installedCua }
      }
      warn(
        `[acp-mcp] Skipping stdio MCP server "${server.name}": command "${server.command}" could not be resolved to an absolute path`
      )
      return null
    })
  )

  return resolvedServers.filter((server): server is McpServer => server !== null)
}
