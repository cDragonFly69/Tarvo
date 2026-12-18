import { expect, it } from 'vitest'
import { nativeAgyGatewayBaseURL } from './cc-switch-antigravity-launch'

it('uses native agy only for known gateway origins without extra headers or bearer auth', () => {
  expect(nativeAgyGatewayBaseURL({ baseURL: 'https://agentrouter.org', bearer: false })).toBe(
    'https://agentrouter.org'
  )
  expect(nativeAgyGatewayBaseURL({ baseURL: 'https://ps.air-outer.com/', bearer: false })).toBe(
    'https://ps.air-outer.com'
  )
  for (const baseURL of [
    'https://agentrouter.org.example.com',
    'https://agentrouter.org:8443',
    'https://agentrouter.org/v1',
    'https://agentrouter.org/?account=other',
    'https://account@agentrouter.org/',
    'http://agentrouter.org',
    'http://127.0.0.1:8317'
  ]) {
    expect(nativeAgyGatewayBaseURL({ baseURL, bearer: false })).toBeUndefined()
  }
  expect(
    nativeAgyGatewayBaseURL({
      baseURL: 'https://agentrouter.org',
      bearer: false,
      customHeaders: { 'x-tenant': 'configured-tenant' }
    })
  ).toBeUndefined()
  expect(
    nativeAgyGatewayBaseURL({ baseURL: 'https://agentrouter.org', bearer: true })
  ).toBeUndefined()
})
