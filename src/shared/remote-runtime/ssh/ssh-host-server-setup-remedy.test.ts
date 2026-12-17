import { expect, it } from 'vitest'
import { sshHostServerSetupRemedy } from './ssh-host-server-setup-remedy'

it('routes uncoded setup failures to available details without overriding transient codes', () => {
  const detail = 'mkdir: Permission denied'
  expect(sshHostServerSetupRemedy(undefined, detail)).toBe('see-details')
  expect(sshHostServerSetupRemedy(undefined, '  ')).toBe('retry')
  expect(sshHostServerSetupRemedy('tavrod_activation_fence_busy', detail)).toBe('retry')
})
