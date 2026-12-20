import { type Dirent, readdirSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { win32 } from 'node:path'

const UNINSTALLER_NAME = 'Uninstall Tavro.exe'
const INSTALL_DIRECTORIES = new Set(['locales', 'resources'])
// Exact names for Electron's non-binary top-level files: a broad .txt/.json/.html/.log match would
// let user documents pass, and the next RMDir /r of InstallLocation would delete them.
const INSTALL_FILES = new Set([
  'tavro.exe',
  UNINSTALLER_NAME.toLowerCase(),
  'icudtl.dat',
  'license.electron.txt',
  'licenses.chromium.html',
  'snapshot_blob.bin',
  'v8_context_snapshot.bin',
  'vk_swiftshader_icd.json'
])
// Electron upgrades add/rename runtime libraries and packs; only these binary types are matched by extension.
const INSTALL_RUNTIME_BINARY = /\.(?:dll|pak)$/i

// The pinned folder becomes InstallLocation, which later updates and uninstalls wipe with RMDir /r;
// pin only a folder holding nothing but an installed Tavro layout so no unrelated files are ever deleted.
function classifyEntries(entries: Dirent[]): WindowsInstallDirectoryStatus {
  if (!entries.some((entry) => entry.isFile() && entry.name === UNINSTALLER_NAME)) {
    return 'not-dedicated'
  }
  return entries.every((entry) =>
    entry.isDirectory()
      ? INSTALL_DIRECTORIES.has(entry.name.toLowerCase())
      : entry.isFile() &&
        (INSTALL_FILES.has(entry.name.toLowerCase()) || INSTALL_RUNTIME_BINARY.test(entry.name))
  )
    ? 'dedicated'
    : 'not-dedicated'
}

export type WindowsInstallDirectoryStatus =
  | 'dedicated'
  | 'not-dedicated'
  | 'contains-whitespace'
  | 'missing'
  | 'not-applicable'

function directoryBlock(directory: string): WindowsInstallDirectoryStatus | undefined {
  if (/\s/.test(directory)) {
    return 'contains-whitespace'
  }
  if (win32.parse(directory).root === directory) {
    return 'not-dedicated'
  }
  return undefined
}

export async function inspectWindowsUpdateInstallDirectory(
  exePath: string
): Promise<WindowsInstallDirectoryStatus> {
  const directory = win32.dirname(exePath)
  const block = directoryBlock(directory)
  if (block) {
    return block
  }
  try {
    return classifyEntries(await readdir(directory, { withFileTypes: true }))
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT'
      ? 'missing'
      : 'not-dedicated'
  }
}

// NSIS updates install to the registry's InstallLocation, which a moved install leaves pointing at the
// default per-user folder; returns the running folder to pass as /D= so the update replaces the copy the user runs.
export function resolveWindowsUpdateInstallDirectory(
  platform: NodeJS.Platform,
  exePath: string
): string | undefined {
  if (platform !== 'win32') {
    return undefined
  }
  const directory = win32.dirname(exePath)
  if (directoryBlock(directory)) {
    return undefined
  }
  try {
    return classifyEntries(readdirSync(directory, { withFileTypes: true })) === 'dedicated'
      ? directory
      : undefined
  } catch {
    return undefined
  }
}
