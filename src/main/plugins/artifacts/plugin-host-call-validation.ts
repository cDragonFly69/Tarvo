import { resolve } from 'node:path'
import type { PluginHostCallFindings } from '../../../shared/plugins/authoring/plugin-host-call-checks'
import type { PluginSurface } from '../../../shared/plugins/frames/plugin-protocol'
import type { PluginManifest } from '../../../shared/plugins/manifest/plugin-manifest'
import { PLUGIN_HOST_API_MAJOR } from '../../../shared/plugins/workers/plugin-host-api-major'
import {
  getPluginHostMethodSpec,
  PLUGIN_HOST_API_MINOR,
  PLUGIN_HOST_METHOD_NAMES
} from '../../../shared/plugins/workers/plugin-host-api'
import {
  PLUGIN_HOST_HAS_SINCE,
  pluginHostMethodRelease
} from '../../../shared/plugins/workers/plugin-host-api-releases'
import {
  validatePluginHostCallsViaRust,
  type RustHostApiCatalog,
  type RustHostApiMethodSpec,
  type RustHostCallScanEntry
} from './rust-manifest-mcp-client'

let cachedHostApiCatalog: RustHostApiCatalog | null = null

function getHostApiCatalog(): RustHostApiCatalog {
  if (cachedHostApiCatalog) {
    return cachedHostApiCatalog
  }
  const namespaces = new Set<string>()
  const methods: Record<string, RustHostApiMethodSpec> = {}
  const surfaces: readonly PluginSurface[] = ['worker', 'panel', 'editor']
  for (const name of PLUGIN_HOST_METHOD_NAMES) {
    const ns = name.split('.')[0]
    if (ns) {
      namespaces.add(ns)
    }
    const spec = getPluginHostMethodSpec(name)
    if (!spec) {
      continue
    }
    const releaseBySurface: Record<string, string | null> = {}
    for (const surface of surfaces) {
      if (spec.surfaces.includes(surface)) {
        releaseBySurface[surface] = pluginHostMethodRelease(spec, surface)
      }
    }
    methods[name] = {
      proposed: Boolean(spec.proposed),
      ...(spec.deprecatedSince !== undefined ? { deprecatedSince: spec.deprecatedSince } : {}),
      surfaces: [...spec.surfaces],
      releaseBySurface
    }
  }
  cachedHostApiCatalog = {
    major: PLUGIN_HOST_API_MAJOR,
    minor: PLUGIN_HOST_API_MINOR,
    hasSince: PLUGIN_HOST_HAS_SINCE,
    namespaces: [...namespaces],
    methods
  }
  return cachedHostApiCatalog
}

function entryFiles(manifest: PluginManifest): RustHostCallScanEntry[] {
  const c = manifest.contributes
  const worker: RustHostCallScanEntry[] = manifest.main
    ? [{ file: manifest.main, surface: 'worker' }]
    : []
  return [
    ...worker,
    ...c.panels.map((panel): RustHostCallScanEntry => ({ file: panel.entry, surface: 'panel' })),
    ...c.customEditors.map((editor): RustHostCallScanEntry => ({
      file: editor.entry,
      surface: 'editor'
    }))
  ]
}

/** The host-call findings `tavro plugin validate` and `pnpm validate:plugin` report for a folder. */
export function validatePluginHostCalls(
  root: string,
  manifest: PluginManifest
): Promise<PluginHostCallFindings> {
  return validatePluginHostCallsViaRust({
    rootDir: resolve(root),
    entries: entryFiles(manifest),
    declaredEngine: manifest.engines.tavro,
    hostApi: getHostApiCatalog()
  })
}
