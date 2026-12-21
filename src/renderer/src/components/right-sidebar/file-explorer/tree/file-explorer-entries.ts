import type { DirEntry } from '../../../../../../shared/file-listing/directory-entry'
import { splitPathSegments } from '../../../../../../shared/file-access/cross-platform-path'

export function shouldIncludeFileExplorerEntry(entry: DirEntry): boolean {
  return entry.name !== '.git' && entry.name !== 'node_modules'
}

export function isDotfileName(name: string): boolean {
  return name.length > 1 && name !== '..' && name.startsWith('.')
}

function isDotfileSegment(segment: string): boolean {
  return isDotfileName(segment)
}

export function isDotfileRelativePath(relativePath: string, rootPath?: string | null): boolean {
  return splitPathSegments(relativePath, rootPath).some(isDotfileSegment)
}
