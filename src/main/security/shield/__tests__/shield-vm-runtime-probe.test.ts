import { homedir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  detectInstalledVmAppName,
  detectVmInstallation,
  execute,
  imageRecipe,
  probeShieldVmRuntime,
  shieldDockerfile
} from '../vm/shield-vm-runtime-probe'

const noAccess = async () => {
  throw new Error('ENOENT')
}

const accessFor = (existingPaths: readonly string[]) => {
  const set = new Set(existingPaths)
  return async (targetPath: string) => {
    if (!set.has(targetPath)) {
      throw new Error('ENOENT')
    }
  }
}

it.each(['lima-vz', 'orbstack', 'container'])(
  'selects the highest usable backend %s',
  async (backend) => {
    const status = await probeShieldVmRuntime(
      async (file, args) => {
        if (file === 'limactl') {
          return JSON.stringify({ name: 'tavro', vmType: 'vz' })
        }
        if (file === 'orbctl') {
          return '1'
        }
        if (args[1]?.includes('.lima') && backend !== 'lima-vz') {
          throw new Error('stopped')
        }
        if (args[1]?.includes('.orbstack') && backend === 'container') {
          throw new Error('stopped')
        }
        if (args.includes('inspect')) {
          return `sha256:ok|${imageRecipe}`
        }
        return '24'
      },
      'darwin',
      'arm64',
      { checkAccess: noAccess, envPath: '' }
    )
    expect(status).toMatchObject({ available: true, backend, state: 'running' })
  }
)
it('rejects a hung CLI and leaves no executable backend', async () => {
  await expect(execute(process.execPath, ['-e', 'setInterval(()=>{},1000)'])).rejects.toThrow(
    'Shield VM command timeout'
  )
  const status = await probeShieldVmRuntime(
    async () => {
      throw new Error('timeout')
    },
    'darwin',
    'arm64',
    { checkAccess: noAccess, envPath: '' }
  )
  expect(status).toMatchObject({
    available: false,
    backend: 'none',
    state: 'missing',
    installHint: expect.stringContaining('brew install')
  })
})
it('requires a local image even with a running daemon', async () => {
  const status = await probeShieldVmRuntime(
    async (file, args) => (file === 'docker' && !args.includes('inspect') ? '24' : ''),
    'darwin',
    'x64',
    { checkAccess: noAccess, envPath: '' }
  )
  expect(status).toMatchObject({ available: false, state: 'running' })
})
it('treats an image built without the current recipe (missing CLIs) as not ready', async () => {
  const calls: string[][] = []
  const status = await probeShieldVmRuntime(
    async (file, args) => {
      calls.push(args)
      if (file !== 'docker') {
        throw new Error('stopped')
      }
      if (args.includes('--version')) {
        return '24'
      }
      if (args.includes('inspect')) {
        return 'sha256:old-partial-image|'
      }
      return '24'
    },
    'darwin',
    'arm64',
    { checkAccess: noAccess, envPath: '' }
  )
  expect(status).toMatchObject({ available: false, state: 'running' })
  const inspectCalls = calls.filter((args) => args.includes('inspect'))
  const hosts = new Set(inspectCalls.map((args) => args[1]))
  expect(inspectCalls.length).toBeGreaterThan(0)
  expect(inspectCalls.length).toBe(hosts.size)
  expect(inspectCalls[0]).toContain('{{.Id}}|{{index .Config.Labels "tavro.shield.recipe"}}')
})
it('treats a missing image id or mismatched recipe as not ready from the single inspect', async () => {
  for (const inspected of [`|${imageRecipe}`, 'sha256:abc|stale-recipe', '']) {
    const status = await probeShieldVmRuntime(
      async (file, args) => {
        if (file !== 'docker') {
          throw new Error('stopped')
        }
        if (args.includes('--version')) {
          return '24'
        }
        if (args.includes('inspect')) {
          return inspected
        }
        return '24'
      },
      'darwin',
      'arm64',
      { checkAccess: noAccess, envPath: '' }
    )
    expect(status).toMatchObject({ available: false, state: 'running' })
  }
})
it('downloads agy over pinned TLS only and installs it root-owned', () => {
  expect(shieldDockerfile).toContain("curl -fsSL --proto '=https' --tlsv1.2 -o /tmp/agy.tgz")
  expect(shieldDockerfile).toContain(
    'install -m 0755 -o root -g root /tmp/antigravity /usr/local/bin/agy'
  )
  expect(shieldDockerfile).not.toContain('mv /tmp/antigravity /usr/local/bin/agy')
  expect(shieldDockerfile).toContain('rm -rf /tmp/antigravity')
})
it('detects OrbStack or Docker in /Applications and ~/Applications and returns undefined when absent', async () => {
  await expect(
    detectInstalledVmAppName('darwin', async (p) => {
      if (!p.endsWith('Applications/OrbStack.app')) {
        throw new Error('ENOENT')
      }
    })
  ).resolves.toBe('OrbStack')
  await expect(
    detectInstalledVmAppName('darwin', async (p) => {
      if (p !== '/Applications/Docker.app') {
        throw new Error('ENOENT')
      }
    })
  ).resolves.toBe('Docker')
  await expect(detectInstalledVmAppName('darwin', noAccess, '')).resolves.toBeUndefined()
})

it('detects OrbStack and Docker across app bundles, CLI paths, sockets, and empty Electron PATH', async () => {
  const home = homedir()

  // Electron GUI app with empty PATH, only /Applications/OrbStack.app & ~/.orbstack/run/docker.sock
  const orbOnly = await detectVmInstallation(
    'darwin',
    accessFor(['/Applications/OrbStack.app', join(home, '.orbstack/run/docker.sock')]),
    ''
  )
  expect(orbOnly).toMatchObject({
    installedAppName: 'OrbStack',
    installedAppPath: '/Applications/OrbStack.app',
    hasOrbStackSocket: true,
    hasOrbStack: true
  })

  // Homebrew /usr/local/bin orbctl & ~/Applications/OrbStack.app
  const orbHome = await detectVmInstallation(
    'darwin',
    accessFor([join(home, 'Applications/OrbStack.app'), '/opt/homebrew/bin/orbctl']),
    ''
  )
  expect(orbHome).toMatchObject({
    installedAppName: 'OrbStack',
    installedAppPath: join(home, 'Applications/OrbStack.app'),
    orbCliPath: '/opt/homebrew/bin/orbctl',
    hasOrbStack: true
  })

  // Stopped OrbStack when CLI fails (e.g. GUI app installed, daemon not started)
  const stoppedOrb = await probeShieldVmRuntime(
    async () => {
      throw new Error('not running')
    },
    'darwin',
    'arm64',
    {
      checkAccess: accessFor(['/Applications/OrbStack.app', '/opt/homebrew/bin/orb']),
      envPath: ''
    }
  )
  expect(stoppedOrb).toMatchObject({
    available: false,
    backend: 'orbstack',
    state: 'stopped',
    installedAppName: 'OrbStack'
  })

  // Docker Desktop via ~/.docker/run/docker.sock and custom PATH fallback
  const dockerCustom = await detectVmInstallation(
    'darwin',
    accessFor([join(home, '.docker/run/docker.sock'), '/custom/bin/docker']),
    '/custom/bin'
  )
  expect(dockerCustom).toMatchObject({
    installedAppName: 'Docker',
    dockerCliPath: '/custom/bin/docker',
    hasDockerSocket: true,
    hasDocker: true
  })
})

it('labels a running Docker Desktop as Docker even when OrbStack is installed but stopped', async () => {
  const status = await probeShieldVmRuntime(
    async (file, args) => {
      if (file === 'orbctl' || file === 'orb') {
        throw new Error('orbstack not running')
      }
      if (file === 'docker') {
        if (args.includes('--version')) {
          return 'Docker version 27.3.1'
        }
        if (args[1]?.includes('.orbstack')) {
          throw new Error('stopped')
        }
        if (args[1]?.includes('.docker/run/docker.sock')) {
          return args.includes('inspect') ? `sha256:abc|${imageRecipe}` : '27.3.1'
        }
        throw new Error('stopped')
      }
      throw new Error('unexpected command')
    },
    'darwin',
    'arm64',
    {
      checkAccess: accessFor(['/Applications/OrbStack.app', '/Applications/Docker.app']),
      envPath: ''
    }
  )
  expect(status).toMatchObject({
    available: true,
    backend: 'container',
    vmName: 'desktop-linux',
    state: 'running',
    installedAppName: 'Docker'
  })
})

it('reports no appName for colima containers and keeps OrbStack for a running orbstack backend', async () => {
  const colima = await probeShieldVmRuntime(
    async (file, args) => {
      if (file !== 'docker') {
        throw new Error('stopped')
      }
      if (args.includes('--version')) {
        return 'Docker version 27.3.1'
      }
      if (args[1]?.includes('.colima')) {
        return args.includes('inspect') ? `sha256:abc|${imageRecipe}` : '27.3.1'
      }
      throw new Error('stopped')
    },
    'darwin',
    'arm64',
    { checkAccess: noAccess, envPath: '' }
  )
  expect(colima).toMatchObject({ available: true, backend: 'container', vmName: 'colima' })
  expect(colima.installedAppName).toBeUndefined()

  const orb = await probeShieldVmRuntime(
    async (file, args) => {
      if (file === 'orbctl') {
        return '1'
      }
      if (file === 'docker' && args.includes('--version')) {
        return 'Docker version 27.3.1'
      }
      if (file === 'docker' && args[1]?.includes('.orbstack')) {
        return args.includes('inspect') ? `sha256:abc|${imageRecipe}` : '27.3.1'
      }
      throw new Error('stopped')
    },
    'darwin',
    'arm64',
    {
      checkAccess: accessFor(['/Applications/OrbStack.app', '/Applications/Docker.app']),
      envPath: ''
    }
  )
  expect(orb).toMatchObject({ available: true, backend: 'orbstack', installedAppName: 'OrbStack' })
})
