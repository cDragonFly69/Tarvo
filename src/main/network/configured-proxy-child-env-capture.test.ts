import { expect, test, vi } from 'vitest'
import { CAPTURE_PROXY_NO_PROXY } from '../../shared/network/network-proxy'

const state = vi.hoisted(() => ({ endpoint: undefined as string | undefined }))

vi.mock('./managed/network-desktop', () => ({
  captureProxyEndpoint: () => state.endpoint
}))

import { withConfiguredProxyEnv } from './configured-proxy-child-env'

test('configured proxy helper uses capture endpoint without overriding explicit proxy env', () => {
  state.endpoint = 'http://tavro-executor:local-secret@127.0.0.1:43111'
  try {
    const captured = withConfiguredProxyEnv({ PATH: '/usr/bin' })
    expect(captured).toMatchObject({
      HTTP_PROXY: state.endpoint,
      HTTPS_PROXY: state.endpoint,
      ALL_PROXY: state.endpoint,
      NO_PROXY: CAPTURE_PROXY_NO_PROXY
    })
    const explicit = { PATH: '/usr/bin', HTTPS_PROXY: 'http://account-proxy.invalid:8080' }
    expect(withConfiguredProxyEnv(explicit)).toBe(explicit)
  } finally {
    state.endpoint = undefined
  }
})
