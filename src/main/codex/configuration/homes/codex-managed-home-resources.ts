import { mkdirSync } from 'node:fs'
import {
  CODEX_BUNDLED_MARKETPLACES_ENTRY,
  CODEX_GLOBAL_INSTRUCTIONS_ENTRY,
  linkSystemCodexResource
} from './codex-home-paths'
import { syncSystemCodexRulesIntoManagedHome } from './codex-managed-home-rules'
const CODEX_SYSTEM_RESOURCE_ENTRIES = [
  'skills',
  'hooks',
  'plugins',
  'plugin-state',
  'computer-use',
  'profile-v2',
  'themes',
  'prompts',
  CODEX_BUNDLED_MARKETPLACES_ENTRY,
  CODEX_GLOBAL_INSTRUCTIONS_ENTRY
] as const

export function syncSystemCodexResourcesIntoManagedHome(
  targetHome: string,
  systemHomePath: string
): void {
  mkdirSync(targetHome, { recursive: true })
  for (const entryName of CODEX_SYSTEM_RESOURCE_ENTRIES) {
    linkSystemCodexResource(systemHomePath, targetHome, entryName)
  }
  syncSystemCodexRulesIntoManagedHome(systemHomePath, targetHome)
}
