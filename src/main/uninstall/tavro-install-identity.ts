import { access, readdir, readFile } from 'node:fs/promises'
import { basename, dirname, join, posix, win32 } from 'node:path'
import type { TavroUninstallInstallKind } from '../../shared/uninstall/tavro-uninstall-types'
import productIdentity from '../../shared/product/product-identity.json'
import { MACOS_PRODUCT_BUNDLE_ID } from '../../shared/product/macos-app-identity'

export type TavroInstallIdentity = {
  installKind: TavroUninstallInstallKind
  appPath: string | null
  removeAppCommand: string | null
  /** Another Tavro build that runs the same ~/.tavro hook scripts. */
  otherTavroBuildName: string | null
}

export type TavroInstallIdentityInput = {
  platform: NodeJS.Platform
  isPackaged: boolean
  /** The running Tavro executable (Electron's `exe` path). */
  exePath: string
  homeDir: string
  env: NodeJS.ProcessEnv
  linuxPackageType: 'deb' | 'rpm' | null
  exists?: (path: string) => Promise<boolean>
  readText?: (path: string) => Promise<string | null>
  listDir?: (path: string) => Promise<string[]>
}

// Every channel (stable, RC, dev builds) ships this bundle id; see config/electron-builder.config.cjs.
// Cask tokens from Casks/tavro.rb and Casks/tavro@rc.rb.
const TAVRO_CASKS = ['tavro', 'tavro@rc']
const CASKROOMS = ['/opt/homebrew/Caskroom', '/usr/local/Caskroom']
const LINUX_PACKAGE_NAME = 'tavro-ide'
const PRODUCT_NAMES = [productIdentity.name, 'Dravion', 'Tavro']

function pathExists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}

function readTextOrNull(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch(() => null)
}

function listDirOrEmpty(path: string): Promise<string[]> {
  return readdir(path).catch(() => [])
}

function macBundleOf(exePath: string): string | null {
  const index = exePath.indexOf('.app/')
  return index === -1 ? null : exePath.slice(0, index + '.app'.length)
}

async function otherMacBuild(
  input: Required<TavroInstallIdentityInput>,
  own: string | null
): Promise<string | null> {
  for (const dir of ['/Applications', join(input.homeDir, 'Applications')]) {
    for (const name of await input.listDir(dir)) {
      const bundle = posix.join(dir, name)
      if (!name.endsWith('.app') || bundle === own) {
        continue
      }
      const plist = await input.readText(posix.join(bundle, 'Contents', 'Info.plist'))
      if (plist?.includes(`<string>${MACOS_PRODUCT_BUNDLE_ID}</string>`)) {
        return basename(name, '.app')
      }
    }
  }
  return null
}

function windowsInstallDirs(env: NodeJS.ProcessEnv): string[] {
  return [
    env.LOCALAPPDATA ? win32.join(env.LOCALAPPDATA, 'Programs') : null,
    env.ProgramFiles ?? null
  ]
    .filter((dir): dir is string => dir !== null)
    .flatMap((dir) => PRODUCT_NAMES.map((name) => win32.join(dir, name)))
}

// Mirrors config/nsis/tavro-other-install-check.nsh: the other registration is the other install dir.
async function otherWindowsBuild(
  input: Required<TavroInstallIdentityInput>,
  own: string | null
): Promise<string | null> {
  for (const dir of windowsInstallDirs(input.env)) {
    if (dir.toLowerCase() === own?.toLowerCase()) {
      continue
    }
    for (const name of PRODUCT_NAMES) {
      if (await input.exists(win32.join(dir, `${name}.exe`))) {
        return `${name} in ${dir}`
      }
    }
  }
  return null
}

async function homebrewCask(input: Required<TavroInstallIdentityInput>): Promise<string | null> {
  for (const cask of TAVRO_CASKS) {
    for (const root of CASKROOMS) {
      if (await input.exists(posix.join(root, cask))) {
        return cask
      }
    }
  }
  return null
}

async function hasLinuxPackage(input: Required<TavroInstallIdentityInput>): Promise<string | null> {
  for (const name of PRODUCT_NAMES) {
    if (await input.exists(`/opt/${name}/tavro-ide`)) {
      return `${name} (system package)`
    }
  }
  return null
}

export async function resolveTavroInstallIdentity(
  raw: TavroInstallIdentityInput
): Promise<TavroInstallIdentity> {
  const input: Required<TavroInstallIdentityInput> = {
    exists: pathExists,
    readText: readTextOrNull,
    listDir: listDirOrEmpty,
    ...raw
  }
  const none = { removeAppCommand: null, otherTavroBuildName: null }
  if (input.platform === 'darwin') {
    const appPath = input.isPackaged ? macBundleOf(input.exePath) : null
    const otherTavroBuildName = await otherMacBuild(input, appPath)
    if (!appPath) {
      return { ...none, installKind: 'unknown', appPath: null, otherTavroBuildName }
    }
    // A cask installs into /Applications; a copy elsewhere is the user's own.
    const cask = dirname(appPath) === '/Applications' ? await homebrewCask(input) : null
    return cask
      ? {
          installKind: 'mac-homebrew',
          appPath,
          removeAppCommand: `brew uninstall --cask ${cask}`,
          otherTavroBuildName
        }
      : { ...none, installKind: 'mac-app', appPath, otherTavroBuildName }
  }
  if (input.platform === 'win32') {
    const appPath = input.isPackaged ? win32.dirname(input.exePath) : null
    return {
      ...none,
      installKind: appPath ? 'windows-installer' : 'unknown',
      appPath,
      otherTavroBuildName: await otherWindowsBuild(input, appPath)
    }
  }
  if (input.platform === 'linux') {
    const appImage = input.isPackaged ? input.env.APPIMAGE?.trim() || null : null
    if (appImage) {
      return {
        ...none,
        installKind: 'linux-appimage',
        appPath: appImage,
        otherTavroBuildName: await hasLinuxPackage(input)
      }
    }
    if (input.isPackaged && input.linuxPackageType) {
      const manager = input.linuxPackageType === 'deb' ? 'apt' : 'dnf'
      return {
        installKind: 'linux-package',
        appPath: dirname(input.exePath),
        removeAppCommand: `sudo ${manager} remove ${LINUX_PACKAGE_NAME}`,
        otherTavroBuildName: null
      }
    }
    return {
      ...none,
      installKind: 'unknown',
      appPath: null,
      otherTavroBuildName: input.isPackaged ? null : await hasLinuxPackage(input)
    }
  }
  return { ...none, installKind: 'unknown', appPath: null }
}

/** NSIS writes `Uninstall <product>.exe` beside the app. */
export async function findWindowsUninstaller(
  installDir: string,
  listDir: (path: string) => Promise<string[]> = listDirOrEmpty
): Promise<string | null> {
  const file = (await listDir(installDir)).find((name) => /^Uninstall .+\.exe$/i.test(name))
  return file ? win32.join(installDir, file) : null
}
