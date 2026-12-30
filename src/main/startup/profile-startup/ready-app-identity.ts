import type { App } from 'electron'
import { mkdirSync } from 'node:fs'
import productIdentity from '../../../shared/product/product-identity.json'
import type { DevInstanceIdentity } from './dev-instance-identity'
import { migrateLegacyUserDataDirectory } from '../../../shared/product/migrate-product-data-directory'

type UserDataApp = Pick<App, 'isPackaged' | 'getPath' | 'setPath'> & {
  commandLine: Pick<App['commandLine'], 'hasSwitch'>
}

export function configurePackagedUserDataPath(
  app: UserDataApp,
  options: { platform: NodeJS.Platform; e2eUserDataDir: string | undefined }
): void {
  if (!app.isPackaged || options.e2eUserDataDir || app.commandLine.hasSwitch('user-data-dir')) {
    return
  }
  const userDataPath = migrateLegacyUserDataDirectory({
    appDataPath: app.getPath('appData'),
    directoryName: productIdentity.compatibility.runtimeDataDirectory,
    legacyDirectoryNames: productIdentity.compatibility.legacyRuntimeDataDirectories,
    retiredAliasNames: productIdentity.compatibility.retiredDataDirectoryAliases,
    platform: options.platform
  })
  mkdirSync(userDataPath, { recursive: true, mode: 0o700 })
  app.setPath('userData', userDataPath)
}

export function configureReadyAppIdentity(
  app: Pick<App, 'isPackaged' | 'setName' | 'setAppUserModelId'>,
  identity: DevInstanceIdentity | null,
  options: { platform: NodeJS.Platform; execPath: string }
): void {
  if (!identity) {
    throw new Error('Development identity is unavailable')
  }
  if (options.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? identity.appUserModelId : options.execPath)
  }
  // Call after ready so the display brand cannot replace the existing macOS encryption identity.
  app.setName(identity.appName)
}
