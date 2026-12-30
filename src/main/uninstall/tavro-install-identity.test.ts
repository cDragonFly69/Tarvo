import { describe, expect, it } from 'vitest'
import { resolveTavroInstallIdentity } from './tavro-install-identity'

function identityForRunningApp(appName: 'Orca' | 'Tavro') {
  const otherAppName = appName === 'Tavro' ? 'Orca' : 'Tavro'
  const bundleIds = {
    Orca: 'com.stablyai.orca',
    Tavro: 'com.stablyai.tavro'
  }
  return resolveTavroInstallIdentity({
    platform: 'darwin',
    isPackaged: true,
    exePath: `/Applications/${appName}.app/Contents/MacOS/${appName}`,
    homeDir: '/Users/tester',
    env: {},
    linuxPackageType: null,
    listDir: async (path) =>
      path === '/Applications' ? [`${appName}.app`, `${otherAppName}.app`] : [],
    readText: async (path) => {
      const foundName = otherAppName
      return path === `/Applications/${foundName}.app/Contents/Info.plist`
        ? `<key>CFBundleIdentifier</key><string>${bundleIds[foundName]}</string>`
        : null
    }
  })
}

describe('macOS install identity', () => {
  it('does not report Orca as another Tavro build', async () => {
    await expect(identityForRunningApp('Tavro')).resolves.toMatchObject({
      installKind: 'mac-app',
      appPath: '/Applications/Tavro.app',
      otherTavroBuildName: null
    })
  })
})
