// The servers "Add an MCP server" lists on desktop and phone: the vendors' MCP apps bots use, plus
// the two that bots reach through Tavro's own connectors instead (GitHub, Linear).
import { BOT_MCP_APPS, botMcpAppUrl, type BotMcpApp } from '../bots/bot-mcp-apps'

export type McpServerCatalogCategory = 'coding' | 'chat' | 'monitoring' | 'docs' | 'more'

export const MCP_SERVER_CATALOG_CATEGORIES: readonly McpServerCatalogCategory[] = [
  'coding',
  'chat',
  'monitoring',
  'docs',
  'more'
]

/** With `headers`, the server takes a token: Add opens Custom server prefilled instead of adding it. */
type McpServerCatalogIdentity = Omit<BotMcpApp, 'category' | 'composio' | 'url' | 'variable'> & {
  category: McpServerCatalogCategory
  headers?: readonly { key: string; value: string }[]
}

export type McpServerCatalogHttpEntry = McpServerCatalogIdentity & {
  url: string
  variable?: BotMcpApp['variable']
  command?: never
  args?: never
}

export type McpServerCatalogEntry =
  | McpServerCatalogHttpEntry
  | (McpServerCatalogIdentity & {
      command: string
      args: readonly string[]
      setup?: 'automatic'
      url?: never
      variable?: never
      headers?: never
    })

/** JSON preserves executable paths and argv across the desktop and phone paste forms. */
export function mcpServerCatalogSource(entry: McpServerCatalogEntry): string {
  return entry.command === undefined
    ? botMcpAppUrl(entry)
    : JSON.stringify({
        mcpServers: { [entry.id]: { command: entry.command, args: entry.args } }
      })
}

const GITHUB: McpServerCatalogEntry = {
  id: 'github',
  name: 'GitHub',
  line: 'Issues, pull requests and code search',
  url: 'https://api.githubcopilot.com/mcp/',
  signIn: 'none',
  headers: [{ key: 'Authorization', value: 'Bearer ' }],
  category: 'coding'
}

const LINEAR: McpServerCatalogEntry = {
  id: 'linear',
  name: 'Linear',
  line: 'Read and update issues and projects',
  url: 'https://mcp.linear.app/mcp',
  signIn: 'browser',
  category: 'docs'
}

const CUA_DRIVER: McpServerCatalogEntry = {
  id: 'cua-driver',
  name: 'Cua Driver',
  line: 'Desktop and browser control; install Cua Driver on this host first',
  command: 'cua-driver',
  args: ['mcp'],
  signIn: 'none',
  category: 'more'
}

const AGY_FAST: McpServerCatalogEntry = {
  id: 'agy-fast',
  name: 'agy-fast',
  line: 'Batched search, atomic edits and concurrent checks. Requires Node.js 20 or later.',
  command: 'npx',
  args: ['-y', 'agy-fast@0.3.4', 'mcp'],
  setup: 'automatic',
  signIn: 'none',
  category: 'coding'
}

// The bots' finer categories past the four named here (mail, sales, design) read as More.
const categoryOf = (category: BotMcpApp['category']): McpServerCatalogCategory =>
  MCP_SERVER_CATALOG_CATEGORIES.find((named) => named === category) ?? 'more'

function catalogEntry({ category, composio: _composio, ...app }: BotMcpApp): McpServerCatalogEntry {
  return { ...app, category: categoryOf(category) }
}

export const MCP_SERVER_CATALOG: readonly McpServerCatalogEntry[] = [
  GITHUB,
  AGY_FAST,
  ...BOT_MCP_APPS.map(catalogEntry).flatMap((entry) =>
    entry.id === 'atlassian' ? [LINEAR, entry] : [entry]
  ),
  CUA_DRIVER
]
