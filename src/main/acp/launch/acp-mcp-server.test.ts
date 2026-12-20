import { describe, expect, it } from 'vitest'
import { resolveAcpMcpServerCommands } from './acp-mcp-server'

describe('resolveAcpMcpServerCommands', () => {
  it('resolves bare stdio commands via PATH and relative paths via cwd while leaving absolute and HTTP servers intact', async () => {
    const resolved = await resolveAcpMcpServerCommands(
      [
        {
          name: 'cua',
          command: '/Applications/CuaDriver.app/Contents/MacOS/cua-driver',
          args: [],
          env: []
        },
        {
          name: 'npx-tool',
          command: 'npx',
          args: ['-y', '@example/mcp'],
          env: []
        },
        {
          name: 'local-script',
          command: './scripts/mcp-server.mjs',
          args: [],
          env: []
        },
        {
          type: 'http',
          name: 'remote',
          url: 'https://example.com/mcp',
          headers: []
        }
      ],
      {
        env: { PATH: '/opt/homebrew/bin:/usr/bin' },
        cwd: '/tmp/workspace',
        resolveCommand: async (command, opts) => {
          expect(command).toBe('npx')
          expect(opts.pathEnv).toBe('/opt/homebrew/bin:/usr/bin')
          return '/opt/homebrew/bin/npx'
        }
      }
    )

    expect(resolved).toEqual([
      {
        name: 'cua',
        command: '/Applications/CuaDriver.app/Contents/MacOS/cua-driver',
        args: [],
        env: []
      },
      {
        name: 'npx-tool',
        command: '/opt/homebrew/bin/npx',
        args: ['-y', '@example/mcp'],
        env: []
      },
      {
        name: 'local-script',
        command: '/tmp/workspace/scripts/mcp-server.mjs',
        args: [],
        env: []
      },
      {
        type: 'http',
        name: 'remote',
        url: 'https://example.com/mcp',
        headers: []
      }
    ])
  })
})
