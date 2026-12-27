import { delimiter, isAbsolute, resolve } from 'node:path'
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

function serverPathEnv(
  server: StdioMcpServer,
  baseEnv: Readonly<Record<string, string | undefined>>
): string | undefined {
  const override = server.env.find((entry) => entry.name === 'PATH' || entry.name === 'Path')?.value
  const base = baseEnv.PATH ?? baseEnv.Path
  const joined = [override, base].filter(Boolean).join(delimiter)
  return joined || undefined
}

/**
 * ACP requires stdio MCP server commands to be absolute paths (strictly enforced by e.g. `dsh`).
 * Resolve bare/relative commands against the session's PATH or cwd before handshake.
 */
export async function resolveAcpMcpServerCommands(
  servers: readonly McpServer[],
  options: {
    env: Readonly<Record<string, string | undefined>>
    cwd: string
    resolveCommand?: (command: string, opts: ResolveCommandOptions) => Promise<string>
  }
): Promise<McpServer[]> {
  const lookup = options.resolveCommand ?? resolveCliCommandAsync
  return Promise.all(
    servers.map(async (server): Promise<McpServer> => {
      if (!isStdioMcpServer(server) || isAbsolute(server.command)) {
        return server
      }
      const trimmed = server.command.trim()
      if (!trimmed) {
        return server
      }
      if (trimmed.includes('/') || trimmed.includes('\\')) {
        return { ...server, command: resolve(options.cwd, trimmed) }
      }
      const resolved = await lookup(trimmed, {
        pathEnv: serverPathEnv(server, options.env)
      }).catch(() => server.command)
      if (isAbsolute(resolved)) {
        return { ...server, command: resolved }
      }
      const installedCua = await resolveInstalledCuaDriverBinary(trimmed)
      return installedCua ? { ...server, command: installedCua } : server
    })
  )
}
