import { createReadStream } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathInsidePluginRoot } from '../../../shared/plugins/artifacts/plugin-root-containment'
import { resolveContainedArtifactViaRust } from './rust-tools-policy-client'

/** Reads plugin files by their real path, refusing any that a symlink takes outside the plugin.
 *  Free of manifest code so the plain-Node check bundle can share it. */

export const PLUGIN_WORKER_ENTRY_MAX_BYTES = 50 * 1024 * 1024

export async function resolveContainedPluginArtifact(
  rootDir: string,
  relativePath: string,
  maxBytes = PLUGIN_WORKER_ENTRY_MAX_BYTES
): Promise<string> {
  const rootReal = await realpath(resolve(rootDir))
  return resolvePathFromRealRoot(rootDir, rootReal, relativePath, 'file', maxBytes)
}

export async function readContainedPluginArtifactText(
  rootDir: string,
  relativePath: string,
  maxBytes: number
): Promise<string> {
  return (await readContainedPluginArtifactBytes(rootDir, relativePath, maxBytes)).toString('utf8')
}

export async function readContainedPluginArtifactBytes(
  rootDir: string,
  relativePath: string,
  maxBytes: number
): Promise<Buffer> {
  const artifact = await resolveContainedPluginArtifact(rootDir, relativePath, maxBytes)
  const chunks: Buffer[] = []
  let totalBytes = 0
  for await (const chunk of createReadStream(artifact)) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    totalBytes += bytes.byteLength
    if (totalBytes > maxBytes) {
      throw new Error(`exceeds the ${maxBytes}-byte artifact limit`)
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks, totalBytes)
}

/** Whether a real path lies strictly inside the plugin's real root. */
export function isInsidePluginRoot(rootReal: string, artifactReal: string): boolean {
  return pathInsidePluginRoot(rootReal, artifactReal) !== null
}

export function resolvePathFromRealRoot(
  rootDir: string,
  rootReal: string,
  relativePath: string,
  kind: 'file' | 'directory',
  maxBytes?: number
): Promise<string> {
  return resolveContainedArtifactViaRust({
    rootDir,
    rootReal,
    relativePath,
    kind,
    maxBytes
  })
}
