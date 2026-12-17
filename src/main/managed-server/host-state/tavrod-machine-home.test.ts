import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import { parseTavrodMachineHomeProbe, tavrodMachineHomeProbeCommand } from './tavrod-machine-home'
import { tavrodMachineClaimCommand } from './tavrod-machine-claim-command'

it.skipIf(process.platform === 'win32')(
  'claims one private home on missing HOME and refuses a planted symlink',
  () => {
    const host = getRemoteHostPlatform('linux-x64')
    const root = mkdtempSync(join(tmpdir(), 'tavrod-home-'))
    const home = join(root, 'missing', 'login')
    const fallback = join(root, `tavro-${process.getuid!()}`)
    const run = (command: string) =>
      execFileSync('/bin/sh', ['-c', command], {
        encoding: 'utf8',
        env: {
          ...process.env,
          HOME: home,
          TAVRO_MACHINE_NAME: '',
          TAVRO_DISABLE_HOME_FALLBACK: ''
        },
        stdio: 'pipe'
      })
    const probe = () =>
      parseTavrodMachineHomeProbe(
        run(tavrodMachineHomeProbeCommand(host).replace('/var/tmp/tavro-', `${root}/tavro-`)),
        host
      )
    try {
      expect(probe().loginHome).toBe(fallback)
      expect(statSync(fallback).mode & 0o777).toBe(0o700)
      run(tavrodMachineClaimCommand(host, fallback, '0123456789abcdef'))
      expect(probe().claim).toEqual({ state: 'present', machineKey: '0123456789abcdef' })
      rmSync(fallback, { recursive: true })
      symlinkSync(root, fallback)
      expect(probe).toThrow(/\nTavro: Unsafe fallback HOME/)
      mkdirSync(home, { recursive: true })
      expect(probe().loginHome).toBe(home)
      if (process.getuid!() !== 0) {
        rmSync(fallback)
        chmodSync(home, 0o500)
        expect(probe().loginHome).toBe(fallback)
        chmodSync(home, 0o700)
        mkdirSync(join(home, '.tavro'))
        chmodSync(home, 0o500)
        expect(probe).toThrow(/\nTavro: Read-only HOME contains Tavro state/)
      }
    } finally {
      if (statSync(home, { throwIfNoEntry: false })) {
        chmodSync(home, 0o700)
      }
      rmSync(root, { recursive: true, force: true })
    }
  }
)
