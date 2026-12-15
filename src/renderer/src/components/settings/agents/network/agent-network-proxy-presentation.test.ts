import { expect, it, vi } from 'vitest'
import {
  readRememberedManualProxyUrl,
  rememberManualProxyUrl
} from './agent-network-proxy-presentation'

it('clears legacy proxy credentials and never persists a credentialed or masked suggestion', () => {
  const items = new Map([['tavro:last-manual-proxy-url', 'http://test:fixture@localhost:9010']])
  vi.stubGlobal('window', {
    localStorage: {
      getItem: items.get.bind(items),
      setItem: items.set.bind(items),
      removeItem: items.delete.bind(items)
    }
  })
  try {
    expect(readRememberedManualProxyUrl()).toBe('')
    expect(items.size).toBe(0)
    rememberManualProxyUrl('http://localhost:9010')
    expect(readRememberedManualProxyUrl()).toBe('http://localhost:9010')
    rememberManualProxyUrl('http://user:fixture@localhost:9010')
    rememberManualProxyUrl('http://***:***@localhost:9010')
    expect(items.size).toBe(0)
  } finally {
    vi.unstubAllGlobals()
  }
})
