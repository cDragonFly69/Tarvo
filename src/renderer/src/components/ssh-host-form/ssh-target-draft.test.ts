import { expect, it } from 'vitest'
import { EMPTY_FORM, getSshTargetDraftConnectionFields } from './ssh-target-draft'

it('only saves complete SSH endpoints and never truncates malformed ports', () => {
  const fields = (host: string, port = '22') =>
    getSshTargetDraftConnectionFields({ ...EMPTY_FORM, host, port })
  expect(fields('sam@[::1]:2200')).toMatchObject({ host: '::1', username: 'sam', port: 2200 })
  expect(fields('ssh://sam@host:2200', '2222').port).toBe(2222)
  expect(fields('host', '22.9').port).toBeNaN()
  expect(fields('host', '22oops').port).toBeNaN()
  expect(fields('ssh://host:').port).toBeNaN()
  expect(fields(':22').host).toBe('')
  expect(fields('sam@').host).toBe('')
  expect(fields('ssh://').host).toBe('')
  expect(fields('[::1]junk').host).toBe('')
})
