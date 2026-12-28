import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveAcpMcpServerCommands } from './acp-mcp-server'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('resolveAcpMcpServerCommands', () => {
  it('skips home directories and unsupported user paths before cwd or PATH resolution', async () => {
    const warnings: string[] = []
    const commands = ['~', '~/', '~other/bin/server', '~other\\bin\\server']
    const resolved = await resolveAcpMcpServerCommands(
      commands.map((command) => ({ name: command, command, args: [], env: [] })),
      {
        env: {},
        cwd: '/repo',
        homeDir: '/home/me',
        platform: 'linux',
        resolveCommand: async () => '/bin/unexpected',
        onWarn: (message) => warnings.push(message)
      }
    )
    expect(resolved).toEqual([])
    expect(warnings).toHaveLength(4)
  })

  it('preserves absolute paths, expands ~/ paths, resolves bare and relative commands, and leaves HTTP servers intact', async () => {
    const resolved = await resolveAcpMcpServerCommands(
      [
        {
          name: 'abs-tool',
          command: '/Applications/CuaDriver.app/Contents/MacOS/cua-driver',
          args: [],
          env: []
        },
        {
          name: 'home-tool',
          command: '~/.local/bin/custom-mcp',
          args: ['--stdio'],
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
        homeDir: '/Users/tester',
        platform: 'darwin',
        resolveCommand: async (command, opts) => {
          expect(command).toBe('npx')
          expect(opts.pathEnv?.startsWith('/opt/homebrew/bin:/usr/bin')).toBe(true)
          expect(opts.pathEnv?.split(':')).toContain('/Users/tester/.local/bin')
          expect(opts.pathEnv?.split(':')).toContain('/usr/local/bin')
          return '/opt/homebrew/bin/npx'
        }
      }
    )

    expect(resolved).toEqual([
      {
        name: 'abs-tool',
        command: '/Applications/CuaDriver.app/Contents/MacOS/cua-driver',
        args: [],
        env: []
      },
      {
        name: 'home-tool',
        command: '/Users/tester/.local/bin/custom-mcp',
        args: ['--stdio'],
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

  it('resolves real bare commands (custom PATH executable and node) to absolute paths without mocks', async () => {
    const binDir = await makeTempDir('tavro-acp-mcp-bin-')
    const customCmd = process.platform === 'win32' ? 'fake-mcp.cmd' : 'fake-mcp'
    const customBin = join(binDir, customCmd)
    await writeFile(customBin, '#!/bin/sh\nexit 0\n', 'utf8')
    if (process.platform !== 'win32') {
      await chmod(customBin, 0o755)
    }

    const resolved = await resolveAcpMcpServerCommands(
      [
        { name: 'custom', command: 'fake-mcp', args: [], env: [] },
        { name: 'node-mcp', command: 'node', args: ['-e', '0'], env: [] }
      ],
      {
        env: { PATH: binDir },
        cwd: '/tmp/workspace'
      }
    )

    expect(resolved).toHaveLength(2)
    expect('command' in resolved[0] ? resolved[0].command : null).toBe(customBin)
    expect('command' in resolved[1] ? resolved[1].command : '').toSatisfy((cmd: string) =>
      isAbsolute(cmd)
    )
  })

  it('keeps PATH priority for cua-driver and falls back to CuaDriver.app when absent from PATH', async () => {
    const fromPath = await resolveAcpMcpServerCommands(
      [{ name: 'cua-driver', command: 'cua-driver', args: ['mcp'], env: [] }],
      {
        env: { PATH: '/custom/bin' },
        cwd: '/tmp/workspace',
        platform: 'darwin',
        resolveCommand: async () => '/custom/bin/cua-driver',
        resolveCuaDriver: async () => '/Applications/CuaDriver.app/Contents/MacOS/cua-driver'
      }
    )
    expect(fromPath).toEqual([
      { name: 'cua-driver', command: '/custom/bin/cua-driver', args: ['mcp'], env: [] }
    ])

    const fromApp = await resolveAcpMcpServerCommands(
      [{ name: 'cua-driver', command: 'cua-driver', args: ['mcp'], env: [] }],
      {
        env: { PATH: '/nonexistent' },
        cwd: '/tmp/workspace',
        platform: 'darwin',
        resolveCommand: async (cmd) => cmd,
        resolveCuaDriver: async () => '/Applications/CuaDriver.app/Contents/MacOS/cua-driver'
      }
    )
    expect(fromApp).toEqual([
      {
        name: 'cua-driver',
        command: '/Applications/CuaDriver.app/Contents/MacOS/cua-driver',
        args: ['mcp'],
        env: []
      }
    ])
  })

  it('warns and skips unresolvable or empty stdio commands without dropping valid MCP servers', async () => {
    const warnings: string[] = []
    const resolved = await resolveAcpMcpServerCommands(
      [
        { name: 'valid-abs', command: '/usr/bin/env', args: [], env: [] },
        { name: 'missing-cmd', command: 'nonexistent-mcp-binary-xyz', args: [], env: [] },
        { name: 'blank-cmd', command: '   ', args: [], env: [] },
        { type: 'http', name: 'valid-http', url: 'https://example.com/mcp', headers: [] }
      ],
      {
        env: { PATH: '/nonexistent' },
        cwd: '/tmp/workspace',
        platform: 'darwin',
        resolveCommand: async (cmd) => cmd,
        resolveCuaDriver: async () => null,
        onWarn: (message) => warnings.push(message)
      }
    )

    expect(resolved).toEqual([
      { name: 'valid-abs', command: '/usr/bin/env', args: [], env: [] },
      { type: 'http', name: 'valid-http', url: 'https://example.com/mcp', headers: [] }
    ])
    expect(warnings).toHaveLength(2)
    expect(
      warnings.some(
        (msg) => msg.includes('missing-cmd') && msg.includes('nonexistent-mcp-binary-xyz')
      )
    ).toBe(true)
    expect(warnings.some((msg) => msg.includes('blank-cmd'))).toBe(true)
  })
})
