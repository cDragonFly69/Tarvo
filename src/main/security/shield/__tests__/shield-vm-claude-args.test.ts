import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TavroShieldBlockedError } from '../shield-types'
import { imageRecipe, shieldDockerfile } from '../vm/shield-vm-runtime-probe'
import { buildVmExecCommand } from '../vm/shield-vm-orchestrator'

const dirs: string[] = []

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

function launchFor(workspace: string, profile: string) {
  return {
    provider: 'claude' as const,
    endpoint: 'http://127.0.0.1:7890',
    timezone: 'UTC',
    policy: {
      isolationTier: 'vm-isolation' as const,
      tier: 'privacy-shield' as const,
      killSwitchEnabled: true,
      driftGuardEnabled: true,
      allowedWorkspacePaths: [workspace],
      allowedLoopbackPorts: []
    },
    vm: {
      host: 'unix:///orbstack',
      name: 'tavro-11111111-1111-1111-1111-111111111111',
      workspace,
      profile
    }
  }
}

describe('claude container launch arguments', () => {
  it('maps mounted paths, stages host-only settings, and still blocks bare host paths', () => {
    const workspace = mkdtempSync(join(tmpdir(), 'shield-ws-'))
    const profile = mkdtempSync(join(tmpdir(), 'shield-profile-'))
    dirs.push(workspace, profile)
    const settings = join(workspace, 'settings.json')
    const route = join(tmpdir(), `shield-route-${process.pid}.json`)
    writeFileSync(settings, '{"model":"sonnet"}')
    writeFileSync(route, '{"env":{}}')
    dirs.push(route)
    const launch = launchFor(workspace, profile)
    const cmd = buildVmExecCommand(
      '/usr/local/bin/claude',
      [
        '--settings',
        settings,
        '--mcp-config',
        route,
        '--add-dir',
        join(workspace, 'extra'),
        '--plugin-dir',
        '/Users/dragonfly/Library/Application Support/Tavro/plugins',
        '--print'
      ],
      launch,
      false,
      {},
      join(workspace, 'src')
    )
    expect(cmd.args).toContain('-w')
    expect(cmd.args[cmd.args.indexOf('-w') + 1]).toBe('/workspace/src')
    expect(cmd.args).toContain('/workspace/settings.json')
    expect(cmd.args).toContain('/workspace/extra')
    expect(cmd.args.some((arg) => arg.startsWith('/shield-profile/staged/'))).toBe(true)
    expect(cmd.args.join('\n')).not.toContain('/Users/')
    expect(cmd.args).not.toContain(route)
    expect(cmd.args).toContain('--print')

    expect(() =>
      buildVmExecCommand('/usr/local/bin/claude', ['/Users/private/secret'], launch)
    ).toThrow(TavroShieldBlockedError)
  })

  it('ships git, pnpm, ripgrep, and python3 in the next image recipe', () => {
    expect(imageRecipe).toBe('shield-image-6')
    expect(shieldDockerfile).toContain(`LABEL tavro.shield.recipe="${imageRecipe}"`)
    expect(shieldDockerfile).toContain('git ripgrep python3 curl ca-certificates')
    expect(shieldDockerfile).toContain('pnpm@12.18.0')
    expect(shieldDockerfile).not.toContain('latest')
  })
})
