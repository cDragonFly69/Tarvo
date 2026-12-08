import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { readNodeFileWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import {
  PLUGIN_MANIFEST_FILENAME,
  PLUGIN_MANIFEST_FILENAMES,
  selectPluginManifestFilenameAsync
} from '../../../shared/plugins/manifest/plugin-manifest-filenames'

// Bound startup/preview metadata reads independently of artifact payload sizes.
export const PLUGIN_MANIFEST_MAX_BYTES = 1024 * 1024

export async function readPluginManifestBytes(rootDir: string, name: string): Promise<Buffer> {
  return (
    await readNodeFileWithinLimit(join(rootDir, name), PLUGIN_MANIFEST_MAX_BYTES, {
      regularFileOnly: true
    })
  ).buffer
}

export async function readPluginManifestText(rootDir: string): Promise<string> {
  const metadata = new Map(
    await Promise.all(
      PLUGIN_MANIFEST_FILENAMES.map(async (name) => {
        try {
          return [name, await lstat(join(rootDir, name))] as const
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            return [name, null] as const
          }
          throw error
        }
      })
    )
  )
  for (const [name, file] of metadata) {
    if (file && !file.isFile()) {
      throw new Error(`${name} is not a regular file`)
    }
    if (file && file.size > PLUGIN_MANIFEST_MAX_BYTES) {
      throw new Error(`${name} exceeds ${PLUGIN_MANIFEST_MAX_BYTES} bytes`)
    }
  }
  const file = await selectPluginManifestFilenameAsync(
    (name) => Boolean(metadata.get(name)),
    (name) => readPluginManifestBytes(rootDir, name)
  )
  if (!file) {
    throw new Error(`missing ${PLUGIN_MANIFEST_FILENAME}`)
  }
  return (await readPluginManifestBytes(rootDir, file)).toString('utf8')
}
