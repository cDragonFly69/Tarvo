import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { findBundleIcnsPath } from '../mac-app-icon-extract'
import {
  extractAppNameFromBundlePath,
  extractMacAppBundlePath,
  MAX_PNG_DATA_URL_LENGTH,
  NetworkProxyAppDetector,
  parseLoopbackProxyPort,
  parseLsofListenEntries,
  parsePsParentEntry,
  SAFE_PNG_DATA_URL_PREFIX,
  sanitizeProxyAppIconDataUrl
} from '../network-proxy-app-detector'

const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

describe('network-proxy-app-detector helpers', () => {
  it('accepts only valid loopback proxy URLs with ports', () => {
    expect(parseLoopbackProxyPort('http://127.0.0.1:7890')).toBe(7890)
    expect(parseLoopbackProxyPort('socks5://localhost:7897')).toBe(7897)
    expect(parseLoopbackProxyPort('http://[::1]:1082')).toBe(1082)

    expect(parseLoopbackProxyPort('http://192.168.1.5:7890')).toBeNull()
    expect(parseLoopbackProxyPort('http://proxy.example.com:8080')).toBeNull()
    expect(parseLoopbackProxyPort('http://127.0.0.1:0')).toBeNull()
    expect(parseLoopbackProxyPort('http://127.0.0.1:70000')).toBeNull()
    expect(parseLoopbackProxyPort('http://127.0.0.1')).toBeNull()
    expect(parseLoopbackProxyPort('ftp://127.0.0.1:7890')).toBeNull()
    expect(parseLoopbackProxyPort('not-a-url')).toBeNull()
    expect(parseLoopbackProxyPort(null)).toBeNull()
  })

  it('sanitizes icon data URLs strictly to bounded base64 data:image/png;base64,', () => {
    expect(sanitizeProxyAppIconDataUrl(VALID_PNG_DATA_URL)).toBe(VALID_PNG_DATA_URL)
    expect(sanitizeProxyAppIconDataUrl('data:image/png;base64,')).toBeUndefined()
    expect(sanitizeProxyAppIconDataUrl('data:image/png;base64,not valid!base64')).toBeUndefined()
    expect(
      sanitizeProxyAppIconDataUrl(
        `${SAFE_PNG_DATA_URL_PREFIX}${'A'.repeat(MAX_PNG_DATA_URL_LENGTH)}`
      )
    ).toBeUndefined()
    expect(sanitizeProxyAppIconDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeUndefined()
    expect(sanitizeProxyAppIconDataUrl('javascript:alert(1)')).toBeUndefined()
    expect(sanitizeProxyAppIconDataUrl('https://example.com/icon.png')).toBeUndefined()
    expect(sanitizeProxyAppIconDataUrl(undefined)).toBeUndefined()
  })

  it('parses lsof -F pcn and ps outputs and extracts .app bundle paths', () => {
    const entries = parseLsofListenEntries(
      ['p27962', 'cFlClashCore', 'f11', 'n127.0.0.1:7890', 'p27962', 'n[::1]:7890'].join('\n')
    )
    expect(entries).toEqual([{ pid: 27962, command: 'FlClashCore' }])

    expect(
      parsePsParentEntry('  27959 /Applications/FlClash.app/Contents/MacOS/FlClashCore\n')
    ).toEqual({
      ppid: 27959,
      comm: '/Applications/FlClash.app/Contents/MacOS/FlClashCore'
    })

    expect(extractMacAppBundlePath('/Applications/FlClash.app/Contents/MacOS/FlClashCore')).toBe(
      '/Applications/FlClash.app'
    )
    expect(
      extractMacAppBundlePath('/Users/alice/Applications/Clash Verge.app/Contents/MacOS/verge')
    ).toBe('/Users/alice/Applications/Clash Verge.app')
    expect(extractMacAppBundlePath('/opt/homebrew/bin/mihomo')).toBeNull()
    expect(extractAppNameFromBundlePath('/Applications/FlClash.app')).toBe('FlClash')
    expect(extractAppNameFromBundlePath('/Applications/Clash Verge.app')).toBe('Clash Verge')
  })
})

describe('NetworkProxyAppDetector', () => {
  it('resolves FlClashCore inside /Applications/FlClash.app directly and extracts icon', async () => {
    const runLsof = vi.fn(async () => 'p27962\ncFlClashCore\nf11\nn127.0.0.1:7890\n')
    const runPs = vi.fn(async (pid: number) => {
      if (pid === 27962) {
        return '27959 /Applications/FlClash.app/Contents/MacOS/FlClashCore\n'
      }
      return ''
    })
    const getFileIconDataUrl = vi.fn(async () => VALID_PNG_DATA_URL)

    const detector = new NetworkProxyAppDetector({
      platform: 'darwin',
      runLsof,
      runPs,
      getFileIconDataUrl
    })

    const result = await detector.detect('http://127.0.0.1:7890')
    expect(result).toEqual({
      proxyAppName: 'FlClash',
      proxyAppIconDataUrl: VALID_PNG_DATA_URL
    })
    expect(runLsof).toHaveBeenCalledWith(7890)
    expect(getFileIconDataUrl).toHaveBeenCalledWith('/Applications/FlClash.app')
  })

  it('walks parent process chain up to find .app bundle when core binary is outside .app', async () => {
    const runLsof = vi.fn(async () => 'p5001\ncmihomo\nn127.0.0.1:7897\n')
    const runPs = vi.fn(async (pid: number) => {
      if (pid === 5001) {
        return '5000 /tmp/runtime/mihomo\n'
      }
      if (pid === 5000) {
        return '4999 /usr/local/bin/helper\n'
      }
      if (pid === 4999) {
        return '1 /Applications/Clash Verge.app/Contents/MacOS/clash-verge\n'
      }
      return ''
    })
    const getFileIconDataUrl = vi.fn(async () => VALID_PNG_DATA_URL)

    const detector = new NetworkProxyAppDetector({
      platform: 'darwin',
      runLsof,
      runPs,
      getFileIconDataUrl
    })

    const result = await detector.detect('socks5://127.0.0.1:7897')
    expect(result).toEqual({
      proxyAppName: 'Clash Verge',
      proxyAppIconDataUrl: VALID_PNG_DATA_URL
    })
    expect(getFileIconDataUrl).toHaveBeenCalledWith('/Applications/Clash Verge.app')
  })

  it('falls back to /Applications bundle lookup when process chain has no .app path', async () => {
    const detector = new NetworkProxyAppDetector({
      platform: 'darwin',
      homeDir: '/Users/alice',
      runLsof: async () => 'p8100\ncFlClashCore\nn127.0.0.1:7890\n',
      runPs: async () => '1 /opt/local/FlClashCore\n',
      pathExists: async (p) => p === '/Applications/FlClash.app',
      getFileIconDataUrl: async () => VALID_PNG_DATA_URL
    })

    const result = await detector.detect('http://127.0.0.1:7890')
    expect(result).toEqual({
      proxyAppName: 'FlClash',
      proxyAppIconDataUrl: VALID_PNG_DATA_URL
    })
  })

  it('drops non-PNG icon data URLs and skips probing for non-loopback or non-darwin', async () => {
    const runLsof = vi.fn(async () => 'p100\ncFlClashCore\nn127.0.0.1:7890\n')
    const detector = new NetworkProxyAppDetector({
      platform: 'darwin',
      runLsof,
      runPs: async () => '1 /Applications/FlClash.app/Contents/MacOS/FlClashCore\n',
      getFileIconDataUrl: async () => 'data:image/svg+xml;base64,PHN2Zz4='
    })

    expect(await detector.detect('http://192.168.1.99:7890')).toEqual({})
    expect(runLsof).not.toHaveBeenCalled()

    expect(await detector.detect('http://127.0.0.1:7890')).toEqual({
      proxyAppName: 'FlClash'
    })

    const linuxDetector = new NetworkProxyAppDetector({
      platform: 'linux',
      runLsof
    })
    expect(await linuxDetector.detect('http://127.0.0.1:7890')).toEqual({})
  })

  it('skips self-app bundles and helper processes (Tavro/Electron) without leaking fallback hints', async () => {
    const detector = new NetworkProxyAppDetector({
      platform: 'darwin',
      runLsof: async () => 'p9001\ncElectron\nn127.0.0.1:65224\n',
      runPs: async () => '1 /Applications/Tavro.app/Contents/MacOS/Tavro\n',
      getFileIconDataUrl: async () => VALID_PNG_DATA_URL
    })

    const result = await detector.detect('http://127.0.0.1:65224')
    expect(result).toEqual({})

    const helperDetector = new NetworkProxyAppDetector({
      platform: 'darwin',
      runLsof: async () => 'p9002\ncElectron Helper\nn127.0.0.1:65225\n',
      runPs: async () => '1 /tmp/bin/Tavro Helper\n',
      getFileIconDataUrl: async () => VALID_PNG_DATA_URL
    })

    expect(await helperDetector.detect('http://127.0.0.1:65225')).toEqual({})
  })

  it('caches results within TTL and re-probes on forceRefresh or proxy URL change', async () => {
    let clock = 10_000
    const runLsof = vi.fn(async () => 'p27962\ncFlClashCore\nn127.0.0.1:7890\n')
    const detector = new NetworkProxyAppDetector({
      platform: 'darwin',
      cacheTtlMs: 30_000,
      now: () => clock,
      runLsof,
      runPs: async () => '1 /Applications/FlClash.app/Contents/MacOS/FlClashCore\n',
      getFileIconDataUrl: async () => VALID_PNG_DATA_URL
    })

    await detector.detect('http://127.0.0.1:7890')
    clock += 5_000
    await detector.detect('http://127.0.0.1:7890')
    expect(runLsof).toHaveBeenCalledTimes(1)

    await detector.detect('http://127.0.0.1:7890', { forceRefresh: true })
    expect(runLsof).toHaveBeenCalledTimes(2)

    await detector.detect('http://127.0.0.1:7897')
    expect(runLsof).toHaveBeenCalledTimes(3)

    clock += 31_000
    await detector.detect('http://127.0.0.1:7897')
    expect(runLsof).toHaveBeenCalledTimes(4)
  })
})

describe('findBundleIcnsPath containment', () => {
  it('blocks ../ path traversal from Info.plist CFBundleIconFile', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'tavro-icns-test-'))
    try {
      const appBundle = path.join(root, 'FakeProxy.app')
      const contentsDir = path.join(appBundle, 'Contents')
      const resourcesDir = path.join(contentsDir, 'Resources')
      await mkdir(resourcesDir, { recursive: true })
      await writeFile(path.join(root, 'outside.icns'), 'fake-icns-outside')
      await writeFile(
        path.join(contentsDir, 'Info.plist'),
        '<plist><dict><key>CFBundleIconFile</key><string>../../../outside.icns</string></dict></plist>'
      )

      expect(await findBundleIcnsPath(appBundle)).toBeNull()

      const safeIcns = path.join(resourcesDir, 'AppIcon.icns')
      await writeFile(safeIcns, 'fake-icns-inside')
      expect(await findBundleIcnsPath(appBundle)).toBe(safeIcns)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
