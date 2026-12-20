import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import {
  TAVROD_NODE_RUNTIME_DIR_PREFIX,
  TAVROD_NODE_RUNTIME_MARKER_FILENAME,
  TAVROD_NODE_RUNTIME_POSIX_EXECUTABLE,
  TAVROD_RUNTIMES_DIRNAME,
  TAVROD_SERVER_ENTRY_FILENAME
} from '../../../shared/remote-runtime/tavrod-distribution/tavrod-artifacts'
import { TAVROD_PROFILE_PREFLIGHT_FLAG } from '../../../shared/remote-runtime/tavrod-distribution/tavrod-profile-preflight'
import { getRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import { tavrodProfilePreflightCommand } from './tavrod-remote-preflight'

it.skipIf(process.platform === 'win32')(
  'uses the validated managed home instead of a missing SSH login home',
  () => {
    const root = mkdtempSync(join(tmpdir(), 'tavrod-preflight-'))
    const remoteHome = join(root, "managed user's home")
    const base = join(remoteHome, '.tavro-remote')
    const directory = join(base, 'candidate')
    const sha = 'a'.repeat(64)
    const runtime = join(
      base,
      TAVROD_RUNTIMES_DIRNAME,
      `${TAVROD_NODE_RUNTIME_DIR_PREFIX}${sha}`,
      TAVROD_NODE_RUNTIME_POSIX_EXECUTABLE
    )

    try {
      mkdirSync(directory, { recursive: true })
      mkdirSync(dirname(runtime), { recursive: true })
      writeFileSync(join(directory, TAVROD_NODE_RUNTIME_MARKER_FILENAME), sha)
      const entry = join(directory, TAVROD_SERVER_ENTRY_FILENAME)
      writeFileSync(entry, '')
      writeFileSync(
        runtime,
        '#!/bin/sh\n[ -d "$HOME" ] || exit 1\nprintf "%s\\n" "$HOME" "$TAVRO_BACKGROUND_LAUNCH" "$@"\n',
        { mode: 0o700 }
      )

      const host = getRemoteHostPlatform('linux-x64')
      const daemonRoot = join(root, "daemon's data")
      const command = tavrodProfilePreflightCommand(
        host,
        directory,
        'test-nonce',
        remoteHome,
        daemonRoot
      )
      const output = execFileSync('/bin/sh', ['-c', command], {
        env: { ...process.env, HOME: join(root, 'missing-login-home') },
        encoding: 'utf8'
      })
      expect(output.trimEnd().split('\n')).toEqual([
        remoteHome,
        '1',
        entry,
        TAVROD_PROFILE_PREFLIGHT_FLAG,
        'test-nonce',
        daemonRoot
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
)
