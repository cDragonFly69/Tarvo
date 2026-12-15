import { describe, expect, it } from 'vitest'
import {
  formatProxyBypassList,
  parseManualProxyInput,
  parseProxyBypassList,
  redactProxyUrl
} from './network-proxy'

describe('network-proxy manual input & bypass helpers', () => {
  it('accepts full proxy URLs and coerces bare host:port corporate proxy inputs to http://', () => {
    expect(parseManualProxyInput('10.10.1.5:8080')).toEqual({
      ok: true,
      value: 'http://10.10.1.5:8080'
    })
    expect(parseManualProxyInput('proxy.corp.local:3128')).toEqual({
      ok: true,
      value: 'http://proxy.corp.local:3128'
    })
    expect(parseManualProxyInput('[::1]:7890')).toEqual({
      ok: true,
      value: 'http://[::1]:7890'
    })
    expect(parseManualProxyInput('socks5://127.0.0.1:7891')).toEqual({
      ok: true,
      value: 'socks5://127.0.0.1:7891'
    })
    expect(parseManualProxyInput('http://alice:secret@proxy.corp.local:8080/ignored')).toEqual({
      ok: true,
      value: 'http://alice:secret@proxy.corp.local:8080'
    })
    expect(parseManualProxyInput('   ')).toEqual({ ok: true, value: '' })
  })

  it('rejects unsupported protocols and malformed proxy inputs', () => {
    expect(parseManualProxyInput('127.0.0.1:0')).toMatchObject({ ok: false, code: 'invalid' })
    expect(parseManualProxyInput('socks5://localhost:0')).toMatchObject({
      ok: false,
      code: 'invalid'
    })
    expect(parseManualProxyInput('http://proxy:')).toMatchObject({ ok: false, code: 'invalid' })
    expect(parseManualProxyInput('ftp://proxy.corp.local:21')).toMatchObject({
      ok: false,
      code: 'unsupportedProtocol'
    })
    expect(parseManualProxyInput('not a proxy')).toMatchObject({
      ok: false,
      code: 'invalid'
    })
  })

  it('redacts embedded proxy credentials while preserving scheme and host', () => {
    expect(redactProxyUrl('http://alice:secret@proxy.corp.local:8080')).toBe(
      'http://***:***@proxy.corp.local:8080'
    )
    expect(redactProxyUrl('socks5://127.0.0.1:7890')).toBe('socks5://127.0.0.1:7890')
  })

  it('round-trips bypass host lists cleanly across commas, semicolons, and newlines', () => {
    const parsed = parseProxyBypassList('localhost, 127.0.0.1;\n*.corp.local, localhost')
    expect(parsed).toEqual(['localhost', '127.0.0.1', '*.corp.local'])
    expect(formatProxyBypassList(parsed)).toBe('localhost;127.0.0.1;*.corp.local')
  })
})
