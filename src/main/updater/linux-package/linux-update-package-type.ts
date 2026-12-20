import { access, readFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import {
  hasTrustedPackageManagerAsync,
  hasTrustedPackageManagerFor
} from './linux-package-install-command'
import type { LinuxRootPackageType } from '../../../shared/updater/update-status-types'

export type LinuxPackageType = LinuxRootPackageType | 'non-root' | 'unusable'

let cachedPackageType: LinuxPackageType | undefined
let cachedExternallyManaged: boolean | undefined

function warnMarkerUnusable(detail: string): void {
  console.warn(`[updater] linux package-type marker unusable: ${detail}`)
}

function isAbsolutePathString(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && !value.includes('\0') && path.isAbsolute(value)
  )
}

function isInsideDirectory(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return (
    relative.length > 0 &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  )
}

export function isLegacyAppImageRuntimeIdentity(identity: {
  appImagePath: unknown
  appDirPath: unknown
  execPath: unknown
  resourcesPath: unknown
}): boolean {
  if (
    !isAbsolutePathString(identity.appImagePath) ||
    !isAbsolutePathString(identity.appDirPath) ||
    !isAbsolutePathString(identity.execPath) ||
    !isAbsolutePathString(identity.resourcesPath)
  ) {
    return false
  }
  return (
    isInsideDirectory(identity.appDirPath, identity.execPath) &&
    isInsideDirectory(identity.appDirPath, identity.resourcesPath)
  )
}

function hasLegacyAppImageRuntimeIdentity(resourcesPath: unknown): boolean {
  return isLegacyAppImageRuntimeIdentity({
    appImagePath: process.env.APPIMAGE,
    appDirPath: process.env.APPDIR,
    execPath: process.execPath,
    resourcesPath
  })
}

function classifyMarker(raw: string): LinuxPackageType {
  const value = raw.trim()
  if (value === 'deb' || value === 'rpm') {
    return value
  }
  if (value === 'AppImage') {
    return 'non-root'
  }
  warnMarkerUnusable('marker is not AppImage, deb, or rpm')
  return 'unusable'
}

function markerFailure(error: unknown, resourcesPath: string): LinuxPackageType {
  const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
  if (missing && hasLegacyAppImageRuntimeIdentity(resourcesPath)) {
    return 'non-root'
  }
  warnMarkerUnusable(missing ? 'marker missing' : 'marker unreadable')
  return 'unusable'
}
function markerLocation(): string | undefined {
  if (process.platform !== 'linux' || !app.isPackaged) {
    return undefined
  }
  if (!process.resourcesPath) {
    warnMarkerUnusable('resourcesPath unavailable')
    return ''
  }
  return process.resourcesPath
}

function readPackageTypeMarker(): LinuxPackageType {
  const root = markerLocation()
  if (!root) {
    return root === undefined ? 'non-root' : 'unusable'
  }
  try {
    return classifyMarker(readFileSync(path.join(root, 'package-type'), 'utf8'))
  } catch (error) {
    return markerFailure(error, root)
  }
}

export async function getLinuxPackageTypeAsync(): Promise<LinuxPackageType> {
  if (cachedPackageType !== undefined) {
    return cachedPackageType
  }
  const root = markerLocation()
  if (!root) {
    return root === undefined ? 'non-root' : 'unusable'
  }
  try {
    const marker = await readFile(path.join(root, 'package-type'), 'utf8')
    return (cachedPackageType ??= classifyMarker(marker))
  } catch (error) {
    return (cachedPackageType ??= markerFailure(error, root))
  }
}

export async function isExternallyManagedLinuxInstallAsync(): Promise<boolean> {
  if (cachedExternallyManaged !== undefined) {
    return cachedExternallyManaged
  }
  const type = await getLinuxPackageTypeAsync()
  if (type !== 'deb' && type !== 'rpm') {
    return false
  }
  if (!(await hasTrustedPackageManagerAsync(type))) {
    return true
  }
  if (type === 'deb') {
    try {
      await access(DPKG_FILE_LIST)
    } catch {
      return true
    }
  }
  return false
}

/** Packaged Linux builds require a valid marker, except legacy AppImages with a missing marker. */
export function getLinuxPackageType(): LinuxPackageType {
  if (cachedPackageType === undefined) {
    cachedPackageType = readPackageTypeMarker()
  }
  return cachedPackageType
}

export function getLinuxRootPackageType(): LinuxRootPackageType | null {
  const packageType = getLinuxPackageType()
  return packageType === 'deb' || packageType === 'rpm' ? packageType : null
}

// electron-builder's deb.packageName. dpkg writes this list for every package it installs.
const DPKG_FILE_LIST = '/var/lib/dpkg/info/tavro-ide.list'

/** Repackagers can inherit deb/rpm markers; require the same manager discovery used for installation. */
export function isExternallyManagedLinuxInstall(): boolean {
  if (cachedExternallyManaged === undefined) {
    const packageType = getLinuxRootPackageType()
    cachedExternallyManaged =
      packageType !== null &&
      (!hasTrustedPackageManagerFor(packageType) ||
        // Why: Arch ships dpkg, and a pacman package built from our .deb keeps the deb marker.
        // `dpkg -i` there unpacks over pacman's files before its dependency check fails.
        (packageType === 'deb' && !existsSync(DPKG_FILE_LIST)))
  }
  return cachedExternallyManaged
}
