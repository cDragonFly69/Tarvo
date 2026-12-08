export const PLUGIN_MANIFEST_FILENAME = 'tavro-plugin.json'
export const LEGACY_PLUGIN_MANIFEST_FILENAME = 'orca-plugin.json'
export const PLUGIN_MANIFEST_FILENAMES = [
  PLUGIN_MANIFEST_FILENAME,
  LEGACY_PLUGIN_MANIFEST_FILENAME
] as const

type PluginManifestFilename = (typeof PLUGIN_MANIFEST_FILENAMES)[number]

export async function selectPluginManifestFilenameAsync(
  has: (name: PluginManifestFilename) => boolean,
  read: (name: PluginManifestFilename) => Promise<Uint8Array>
): Promise<PluginManifestFilename | null> {
  const [current, legacy] = PLUGIN_MANIFEST_FILENAMES
  if (!has(current) || !has(legacy)) {
    return selectPluginManifestFilename(has)
  }
  const [currentBytes, legacyBytes] = await Promise.all([read(current), read(legacy)])
  return selectPluginManifestFilename(has, (name) =>
    name === current ? currentBytes : legacyBytes
  )
}

export function selectPluginManifestFilename(
  has: (name: PluginManifestFilename) => boolean,
  read?: (name: PluginManifestFilename) => Uint8Array
): PluginManifestFilename | null {
  const [current, legacy] = PLUGIN_MANIFEST_FILENAMES
  if (has(current)) {
    if (has(legacy)) {
      const currentBytes = read?.(current)
      const legacyBytes = read?.(legacy)
      const same =
        currentBytes !== undefined &&
        legacyBytes !== undefined &&
        currentBytes.length === legacyBytes.length &&
        currentBytes.every((byte, index) => byte === legacyBytes[index])
      if (!same) {
        throw new Error(
          `Both ${current} and legacy ${legacy} exist with different contents. Keep one plugin manifest.`
        )
      }
    }
    return current
  }
  return has(legacy) ? legacy : null
}
