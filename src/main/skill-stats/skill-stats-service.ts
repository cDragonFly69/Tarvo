import { basename, join } from 'node:path'
import type { Repo } from '../../shared/repository/repo-types'
import type { SkillStatsSnapshot } from '../../shared/skill-stats/skill-stats-types'
import { extractSkillInvocations } from './skill-invocation-extractor'
import { scanSkillInventory, type SkillInventoryRoot } from './skill-inventory-scanner'

const CACHE_TTL_MS = 30_000

let cachedSnapshot: SkillStatsSnapshot | null = null
let inFlightScan: Promise<SkillStatsSnapshot> | null = null

export function clearSkillStatsCache(): void {
  cachedSnapshot = null
}

function repoSkillRoots(repos: readonly Repo[] | undefined): SkillInventoryRoot[] {
  if (!repos || repos.length === 0) {
    return []
  }
  const roots: SkillInventoryRoot[] = []
  for (const repo of repos) {
    if (!repo.path) {
      continue
    }
    const label = basename(repo.path) || repo.path
    roots.push(
      {
        path: join(repo.path, '.claude', 'skills'),
        sourceGroup: 'personal',
        sourceLabel: `${label} (.claude)`,
        maxDepth: 2
      },
      {
        path: join(repo.path, '.agents', 'skills'),
        sourceGroup: 'personal',
        sourceLabel: `${label} (.agents)`,
        maxDepth: 2
      }
    )
  }
  return roots
}

export async function getSkillUsageStats(options?: {
  forceRefresh?: boolean
  repos?: readonly Repo[]
  homeDir?: string
  builtinRoots?: readonly string[]
}): Promise<SkillStatsSnapshot> {
  const forceRefresh = options?.forceRefresh === true
  const now = Date.now()

  if (!forceRefresh && cachedSnapshot && now - cachedSnapshot.scannedAt < CACHE_TTL_MS) {
    return { ...cachedSnapshot, cached: true }
  }

  if (inFlightScan) {
    return inFlightScan
  }

  const run = (async (): Promise<SkillStatsSnapshot> => {
    const inventory = await scanSkillInventory({
      homeDir: options?.homeDir,
      builtinRoots: options?.builtinRoots,
      extraRoots: repoSkillRoots(options?.repos)
    })
    const knownSkillNames = new Set(inventory.map((item) => item.name.trim().toLowerCase()))
    const events = await extractSkillInvocations({
      homeDir: options?.homeDir,
      knownSkillNames
    })
    const snapshot: SkillStatsSnapshot = {
      inventory,
      events,
      scannedAt: Date.now(),
      cached: false
    }
    cachedSnapshot = snapshot
    return snapshot
  })().finally(() => {
    if (inFlightScan === run) {
      inFlightScan = null
    }
  })

  inFlightScan = run
  return run
}
