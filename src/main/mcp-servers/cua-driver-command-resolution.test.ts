import { chmod, lstat, mkdir, mkdtemp, readlink, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveAcpMcpServerCommands } from '../acp/launch/acp-mcp-server'
import { syncSystemCodexResourcesIntoManagedHome } from '../codex/configuration/homes/codex-managed-home-resources'
import { scrubShieldEnvironment } from '../security/shield/shield-environment-scrubber'
import {
  isBareCuaDriverCommand,
  resolveCuaDriverCommandSync,
  resolveInstalledCuaDriverBinary,
  resolveInstalledCuaDriverBinarySync
} from './cua-driver-command-resolution'
import { SessionMcpTools, withSessionMcpToolsEnv } from './session-mcp-tools'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('cua-driver & computer-use plugin fixes', () => {
  it('resolves bare cua-driver to an installed macOS CuaDriver.app binary', async () => {
    const root = await makeTempDir('tavro-cua-bin-')
    const appBin = join(root, 'CuaDriver.app', 'Contents', 'MacOS', 'cua-driver')
    await mkdir(join(root, 'CuaDriver.app', 'Contents', 'MacOS'), { recursive: true })
    await writeFile(appBin, '#!/bin/sh\nexit 0\n', 'utf8')
    await chmod(appBin, 0o755)

    expect(isBareCuaDriverCommand('cua-driver')).toBe(true)
    expect(isBareCuaDriverCommand('/Applications/CuaDriver.app/Contents/MacOS/cua-driver')).toBe(
      false
    )
    expect(
      await resolveInstalledCuaDriverBinary('cua-driver', {
        platform: 'darwin',
        appBundlePaths: [appBin]
      })
    ).toBe(appBin)
    expect(
      resolveInstalledCuaDriverBinarySync('cua-driver', {
        platform: 'darwin',
        appBundlePaths: [appBin]
      })
    ).toBe(appBin)
    expect(
      await resolveInstalledCuaDriverBinary('cua-driver', {
        platform: 'linux',
        appBundlePaths: [appBin]
      })
    ).toBeNull()
    expect(
      await resolveInstalledCuaDriverBinary('other-mcp', {
        platform: 'darwin',
        appBundlePaths: [appBin]
      })
    ).toBeNull()
  })

  it('adds loopback NO_PROXY entries for non-relayed command MCP servers without removing proxy vars', async () => {
    const tools = await SessionMcpTools.for(
      { grant: async () => ({ origin: 'http://127.0.0.1:1', token: 'unused' }) },
      { bot: null, agent: 'claude' },
      {
        host: {
          folder: '/tmp/mcp-host',
          servers: [{ name: 'cua-driver', command: '/usr/local/bin/cua-driver', args: ['mcp'] }]
        }
      }
    )

    const env = withSessionMcpToolsEnv(
      {
        HTTP_PROXY: 'http://127.0.0.1:7890',
        HTTPS_PROXY: 'http://127.0.0.1:7890',
        NO_PROXY: 'internal.local'
      },
      tools
    )

    expect(env.HTTP_PROXY).toBe('http://127.0.0.1:7890')
    expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:7890')
    expect(env.NO_PROXY).toBe('internal.local,127.0.0.1,localhost,::1')
    expect(env.no_proxy).toBe('internal.local,127.0.0.1,localhost,::1')
  })

  it('preserves GUI display vars and Codex SKY_CUA_SERVICE_PATH under Shield scrubbing', () => {
    const clean = scrubShieldEnvironment(
      {
        PATH: '/usr/bin:/bin',
        DISPLAY: ':0',
        WAYLAND_DISPLAY: 'wayland-0',
        XAUTHORITY: '/tmp/.Xauthority',
        XDG_RUNTIME_DIR: '/run/user/1000',
        SKY_CUA_SERVICE_PATH: '/Users/test/.codex/computer-use/Codex Computer Use.app',
        SECRET_TOKEN: 'must-be-scrubbed'
      },
      { provider: 'codex', endpoint: 'http://127.0.0.1:9999' }
    )

    expect(clean.DISPLAY).toBe(':0')
    expect(clean.WAYLAND_DISPLAY).toBe('wayland-0')
    expect(clean.XAUTHORITY).toBe('/tmp/.Xauthority')
    expect(clean.XDG_RUNTIME_DIR).toBe('/run/user/1000')
    expect(clean.SKY_CUA_SERVICE_PATH).toBe(
      '/Users/test/.codex/computer-use/Codex Computer Use.app'
    )
    expect(clean.SECRET_TOKEN).toBeUndefined()
    expect(clean.NO_PROXY).toBe('127.0.0.1,localhost,::1')
  })

  it('links system Codex computer-use directory into managed Codex homes', async () => {
    const root = await makeTempDir('tavro-codex-cua-')
    const systemHome = join(root, 'system-codex')
    const managedHome = join(root, 'managed-codex')
    await mkdir(join(systemHome, 'computer-use'), { recursive: true })
    await writeFile(join(systemHome, 'computer-use', 'config.json'), '{}', 'utf8')

    syncSystemCodexResourcesIntoManagedHome(managedHome, systemHome)

    const linked = join(managedHome, 'computer-use')
    const stat = await lstat(linked)
    expect(stat.isSymbolicLink()).toBe(true)
    expect(await readlink(linked)).toBe(join(systemHome, 'computer-use'))
  })

  it('keeps ACP server resolution safe when PATH lookup returns a bare command', async () => {
    const warnings: string[] = []
    const resolved = await resolveAcpMcpServerCommands(
      [{ name: 'cua-driver', command: 'cua-driver', args: ['mcp'], env: [] }],
      {
        cwd: '/tmp',
        env: { PATH: '/nonexistent' },
        resolveCommand: async (cmd) => cmd,
        onWarn: (msg) => warnings.push(msg)
      }
    )
    const installed =
      process.platform === 'darwin' ? await resolveInstalledCuaDriverBinary('cua-driver') : null
    if (installed) {
      expect(resolved).toEqual([{ name: 'cua-driver', command: installed, args: ['mcp'], env: [] }])
    } else {
      // Never leak an unresolvable bare command into ACP session/new.
      expect(resolved).toEqual([])
      expect(warnings.some((msg) => msg.includes('cua-driver'))).toBe(true)
    }
  })

  it('prefers a custom cua-driver wrapper on PATH before falling back to CuaDriver.app', async () => {
    const root = await makeTempDir('tavro-cua-path-')
    const pathBinDir = join(root, 'bin')
    const customWrapper = join(pathBinDir, 'cua-driver')
    const appBin = join(root, 'CuaDriver.app', 'Contents', 'MacOS', 'cua-driver')
    await mkdir(pathBinDir, { recursive: true })
    await mkdir(join(root, 'CuaDriver.app', 'Contents', 'MacOS'), { recursive: true })
    await writeFile(customWrapper, '#!/bin/sh\nexit 0\n', 'utf8')
    await writeFile(appBin, '#!/bin/sh\nexit 0\n', 'utf8')
    await chmod(customWrapper, 0o755)
    await chmod(appBin, 0o755)

    // Custom wrapper on PATH wins: keep bare command so PATH resolves it.
    expect(
      resolveCuaDriverCommandSync('cua-driver', {
        platform: 'darwin',
        env: { PATH: pathBinDir },
        appBundlePaths: [appBin]
      })
    ).toBe('cua-driver')

    // Missing from PATH: fall back to CuaDriver.app binary.
    expect(
      resolveCuaDriverCommandSync('cua-driver', {
        platform: 'darwin',
        env: { PATH: join(root, 'empty-bin') },
        appBundlePaths: [appBin]
      })
    ).toBe(appBin)
  })
})
