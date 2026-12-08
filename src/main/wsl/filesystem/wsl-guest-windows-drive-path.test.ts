import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import {
  resolveGuestNativeProgram,
  resolveGuestNativeProgramAsync
} from './wsl-guest-windows-drive-path'

test.skipIf(process.platform === 'win32')(
  'async WSL lookup preserves native precedence and refuses a Windows-only copy',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'tavro-guest-command-'))
    const nativeBin = join(root, 'native', 'bin')
    const driveBin = join(root, 'windows', 'bin')
    const command = 'tavro-guest-command-fixture'
    try {
      for (const bin of [nativeBin, driveBin]) {
        await mkdir(bin, { recursive: true })
        await writeFile(join(bin, command), '#!/bin/sh\nexit 0\n')
        await chmod(join(bin, command), 0o700)
      }
      const mounts = [join(root, 'windows')]
      const options = { homePath: root, platform: 'linux' as const }
      for (const resolve of [resolveGuestNativeProgram, resolveGuestNativeProgramAsync]) {
        expect(
          await resolve(
            command,
            { ...options, pathEnv: `${driveBin}:${nativeBin}` },
            undefined,
            mounts
          )
        ).toBe(join(nativeBin, command))
        expect(
          await resolve(command, { ...options, pathEnv: driveBin }, undefined, mounts)
        ).toBeNull()
        expect(
          await resolve(
            'tavro-absent-command-fixture',
            { ...options, pathEnv: nativeBin },
            undefined,
            mounts
          )
        ).toBe('tavro-absent-command-fixture')
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
)
