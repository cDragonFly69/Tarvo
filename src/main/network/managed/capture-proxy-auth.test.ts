import { expect, test } from 'vitest'
import {
  CaptureProxyAuthRegistry,
  credentialedProxyUrl,
  isProxyAuthorizationValid
} from './capture-proxy-auth'

test('each channel gets a distinct high-entropy credential and validates constant-time header', () => {
  const registry = new CaptureProxyAuthRegistry()
  registry.reset(['app', 'browser'])
  const app = registry.credential('app')!
  const browser = registry.credential('browser')!
  expect(app.password).not.toBe(browser.password)
  expect(Buffer.from(app.password, 'base64url').length).toBe(32)
  expect(app.authorization).not.toContain(app.password)
  expect(registry.isAuthorized('app', app.authorization)).toBe(true)
  expect(registry.isAuthorized('app', `basic ${app.authorization.slice(6)}`)).toBe(true)
  expect(registry.isAuthorized('app', `Bearer ${app.password}`)).toBe(false)
  expect(registry.isAuthorized('app', browser.authorization)).toBe(false)
  expect(registry.isAuthorized('app', undefined)).toBe(false)
  expect(registry.isAuthorized('missing' as 'app', app.authorization)).toBe(false)
  expect(isProxyAuthorizationValid(app, `${app.authorization} extra`)).toBe(false)
})

test('registry rotates credentials on restart and builds credentialed proxy URLs', () => {
  const registry = new CaptureProxyAuthRegistry()
  registry.reset(['app'])
  const first = registry.credential('app')!
  const firstUrl = registry.proxyUrl('app', 'http://127.0.0.1:43111')!
  expect(firstUrl).toBe(`http://tavro-app:${first.password}@127.0.0.1:43111`)
  registry.reset(['app'])
  const second = registry.credential('app')!
  expect(second.password).not.toBe(first.password)
  expect(registry.isAuthorized('app', first.authorization)).toBe(false)
  registry.clear()
  expect(registry.credential('app')).toBeUndefined()
  expect(registry.proxyUrl('app', 'http://127.0.0.1:43111')).toBeUndefined()
  expect(
    credentialedProxyUrl('http://127.0.0.1:43111/', {
      username: 'tavro-app',
      password: 'a:b@c',
      authorization: 'Basic x'
    })
  ).toBe('http://tavro-app:a%3Ab%40c@127.0.0.1:43111')
})
