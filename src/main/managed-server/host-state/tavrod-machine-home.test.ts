import { chmodSync, mkdirSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import { createTavrodLinuxHomeShellFixture } from '../testing/tavrod-linux-home-shell.fixture'
import { parseTavrodMachineHomeProbe, tavrodMachineHomeProbeCommand } from './tavrod-machine-home'
import { tavrodMachineClaimCommand } from './tavrod-machine-claim-command'
import { tavrodLinuxHomeCommand } from './tavrod-linux-home'

it.skipIf(process.platform === 'win32')(
  'claims one private home on missing HOME and refuses a planted symlink',
  () => {
    const host = getRemoteHostPlatform('linux-x64')
    const fixture = createTavrodLinuxHomeShellFixture()
    const home = join(fixture.root, 'missing', 'login')
    const fallback = join(fixture.varTmp, `tavro-${process.getuid!()}`)
    const command = tavrodMachineHomeProbeCommand(
      host,
      tavrodLinuxHomeCommand({
        runUserRoot: fixture.runUserRoot,
        varTmp: fixture.varTmp,
        tmp: fixture.tmp
      })
    )
    const run = (shell: string) => fixture.run(shell, { HOME: home })
    const probe = () => parseTavrodMachineHomeProbe(run(command), host)
    try {
      expect(probe().loginHome).toBe(fallback)
      expect(statSync(fallback).mode & 0o777).toBe(0o700)
      run(tavrodMachineClaimCommand(host, fallback, '0123456789abcdef'))
      expect(probe().claim).toEqual({ state: 'present', machineKey: '0123456789abcdef' })
      rmSync(fallback, { recursive: true })
      symlinkSync(fixture.root, fallback)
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
      fixture.cleanup()
    }
  }
)
