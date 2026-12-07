// MCP servers ship enabled; an execution host can explicitly opt out with TAVRO_MCP_SERVERS=0.
import { McpServersError } from './mcp-servers-error'

export function isMcpServersFeatureEnabled(): boolean {
  return process.env.TAVRO_MCP_SERVERS !== '0'
}

export function assertMcpServersFeatureEnabled(): void {
  if (!isMcpServersFeatureEnabled()) {
    throw new McpServersError('mcp_servers_off', 'MCP servers aren’t turned on for this host.')
  }
}
