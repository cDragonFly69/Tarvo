import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { RuntimeClient } from '../../../../src/cli/runtime/client'
import {
  MCP_SERVER_CATALOG,
  mcpServerCatalogSource
} from '../../../../src/shared/mcp-servers/mcp-server-catalog'
import type {
  McpHostList,
  McpServer,
  McpServerConnection
} from '../../../../src/shared/mcp-servers/mcp-servers'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const runtime = new RuntimeClient()
const entry = MCP_SERVER_CATALOG.find((item) => item.id === 'agy-fast')!
const listed = (await runtime.call<McpHostList>('mcpServers.list', {})).result
const previous = listed.servers.find((server) => server.name === entry.id)
const server =
  previous ??
  (
    await runtime.call<{ server: McpServer }>('mcpServers.add', {
      name: entry.id,
      source: mcpServerCatalogSource(entry)
    })
  ).result.server
assert(server)
const connection = (
  await runtime.call<McpServerConnection>('mcpServers.connect', {
    id: server.id,
    agent: 'antigravity',
    workspaceId: null
  })
).result
assert.equal(connection.on, true)
assert(connection.on && 'command' in connection)
assert.equal(connection.command, 'npx')
assert.deepEqual(connection.args, ['-y', 'agy-fast@0.3.4', 'mcp'])
const client = new Client({ name: 'tavro-host-addon-check', version: '1.0.0' })
const transport = new StdioClientTransport({
  command: process.env.TAVRO_CLI_COMMAND || 'tavro',
  args: ['mcp', 'connect', server.id, '--agent', 'antigravity', '--outside-workspace'],
  stderr: 'pipe'
})
let failure: unknown
const record: Record<string, unknown> = {
  passed: false,
  name: server.name,
  id: server.id,
  alreadyRegistered: Boolean(previous),
  onForAntigravity: !server.agentsOff.includes('antigravity'),
  sharedProcess: server.sharedProcess
}
try {
  await client.connect(transport, { timeout: 45_000 })
  const tools = (await client.listTools()).tools.map((tool) => tool.name).sort()
  assert.deepEqual(tools, [
    'apply_edits',
    'batch_search',
    'quick_outline',
    'read_slices',
    'run_checks'
  ])
  Object.assign(record, { passed: true, tools, viaTavroMcpConnect: true })
} catch (error) {
  failure = error
  record.error = error instanceof Error ? error.message : String(error)
} finally {
  await client.close()
  record.transportClosed = true
  await writeFile(
    new URL('./host-addon-install.json', import.meta.url),
    `${JSON.stringify(record, null, 2)}\n`
  )
}
console.log(JSON.stringify(record))
if (failure) {
  throw failure
}
