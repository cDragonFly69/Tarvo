import { expect, it } from 'vitest'
import { sshCommandExitError } from '../remote-exec/remote-exec-command'
import { boundedDetail, setupFailure } from './ssh-host-server-setup-failure'

it('keeps the remote exit and redacted stderr without exposing the launch command', () => {
  const cause = sshCommandExitError(
    'private-launch-script',
    13,
    '',
    'Permission denied Bearer example123'
  )
  const failure = setupFailure(new Error('setup failed', { cause }))
  expect(boundedDetail(failure.detail)).toBe(
    'SSH command failed (exit 13): Permission denied [redacted:labeled-kv]'
  )
})
