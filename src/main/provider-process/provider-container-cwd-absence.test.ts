import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChildProcess } from 'node:child_process'
import { spawnManagedProviderProcess } from './managed-provider-process'
import { reportProviderLaunchFailure } from './provider-launch-failure'
import { providerSpawnAbsence } from './provider-executable-missing'

const dirs: string[] = []

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

function enoent(path: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`spawn ${path} ENOENT`), { code: 'ENOENT', path })
}

describe('container workdir spawn absence', () => {
  it('does not blame /workspace when docker is missing', async () => {
    expect(providerSpawnAbsence(enoent('docker'), 'docker', '/workspace')).toBe('executable')
    expect(providerSpawnAbsence(enoent('docker'), 'docker', '/workspace/src')).toBe('executable')
    expect(
      providerSpawnAbsence(
        Object.assign(enoent('docker'), { providerSpawnAbsence: 'launchFolder' }),
        'docker',
        '/shield-profile'
      )
    ).toBe('executable')

    const failure = await reportProviderLaunchFailure(
      enoent('docker'),
      {
        command: 'docker',
        cwd: '/workspace'
      },
      () => {}
    )
    expect(failure).toMatchObject({ providerSpawnAbsence: 'executable' })
    expect(failure).not.toHaveProperty('providerLaunchFolderMissing', true)

    const missing = join(mkdtempSync(join(tmpdir(), 'shield-cwd-')), 'gone')
    dirs.push(join(missing, '..'))
    expect(providerSpawnAbsence(enoent('/usr/bin/claude'), '/usr/bin/claude', missing)).toBe(
      'launchFolder'
    )
  })

  it('keeps a managed docker ENOENT on the executable when cwd is /workspace', async () => {
    const child = new EventEmitter() as ChildProcess
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    Object.assign(child, { stdin, stdout, stderr, kill: () => true })
    const managed = spawnManagedProviderProcess(
      { command: 'docker', args: ['exec', 'tavro'], cwd: '/workspace' },
      {
        site: 'shield-container-cwd',
        platform: 'win32',
        allowHost: false,
        spawnImpl: () => {
          process.nextTick(() => child.emit('error', enoent('docker')))
          return child
        }
      }
    )
    await new Promise((resolve) => process.nextTick(resolve))
    expect(managed.spawnAbsence).toBe('executable')
    stdin.destroy()
    stdout.destroy()
    stderr.destroy()
  })
})
