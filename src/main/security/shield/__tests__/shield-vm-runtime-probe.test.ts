import { expect, it } from 'vitest'
import {
  detectInstalledVmAppName,
  execute,
  probeShieldVmRuntime
} from '../vm/shield-vm-runtime-probe'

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
        return '24'
      },
      'darwin',
      'arm64'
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
    'arm64'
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
    'x64'
  )
  expect(status).toMatchObject({ available: false, state: 'running' })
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
  await expect(
    detectInstalledVmAppName('darwin', async () => {
      throw new Error('ENOENT')
    })
  ).resolves.toBeUndefined()
})
