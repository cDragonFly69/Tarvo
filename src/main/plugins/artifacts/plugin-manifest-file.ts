import {
  readPluginManifestBytesViaRust,
  readPluginManifestTextViaRust
} from './rust-manifest-mcp-client'

// Bound startup/preview metadata reads independently of artifact payload sizes.
export const PLUGIN_MANIFEST_MAX_BYTES = 1024 * 1024

export function readPluginManifestBytes(rootDir: string, name: string): Promise<Buffer> {
  return readPluginManifestBytesViaRust(rootDir, name)
}

export async function readPluginManifestText(rootDir: string): Promise<string> {
  return (await readPluginManifestTextViaRust(rootDir)).text
}
