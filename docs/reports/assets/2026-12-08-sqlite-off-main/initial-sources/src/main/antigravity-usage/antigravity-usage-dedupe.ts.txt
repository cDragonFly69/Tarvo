// Ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7
// apps/server/src/provider/Drivers/antigravityUsageReader.ts (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.

import {
  ANTIGRAVITY_MODEL_IDS,
  rememberAntigravityModel,
  withAntigravityRateModel,
  type AntigravityUsageRecord,
  type UsageCandidate
} from './antigravity-model-ids'
import type { AntigravityDatabaseData, AntigravityUsageFile } from './antigravity-usage-cache'

export function resolveAntigravityCandidates(
  pending: readonly {
    readonly root: string
    readonly path: string
    readonly data: NonNullable<AntigravityDatabaseData>
  }[]
): readonly AntigravityUsageFile[] {
  const models = new Map<number, string | null>()
  for (const { data } of pending) {
    for (const [id, model] of data.models) {
      rememberAntigravityModel(models, id, model)
    }
  }
  const files: { root: string; path: string; records: AntigravityUsageRecord[] }[] = pending.map(
    ({ root, path }) => ({ root, path, records: [] })
  )
  const identities = new Map<string, number>()
  const groups: (UsageCandidate & {
    parent: number
    size: number
    owner: number
    fileIndex: number
  })[] = []

  const find = (index: number): number => {
    let root = index
    while (groups[root]!.parent !== root) {
      root = groups[root]!.parent
    }
    while (index !== root) {
      const parent = groups[index]!.parent
      groups[index]!.parent = root
      index = parent
    }
    return root
  }

  const merge = (left: number, right: number): number => {
    let a = find(left)
    let b = find(right)
    if (a === b) {
      return a
    }
    if (groups[a]!.size < groups[b]!.size) {
      ;[a, b] = [b, a]
    }
    const target = groups[a]!
    const source = groups[b]!
    const first = target.owner < source.owner ? target : source
    const bestModel =
      source.modelQuality === target.modelQuality
        ? first
        : source.modelQuality > target.modelQuality
          ? source
          : target
    const bestTime =
      source.timestampQuality > target.timestampQuality ||
      (source.timestampQuality === target.timestampQuality &&
        source.record.timestampMs < target.record.timestampMs)
        ? source
        : target
    const x = target.record.totals
    const y = source.record.totals
    target.record = {
      ...first.record,
      model: bestModel.record.model,
      timestampMs: bestTime.record.timestampMs,
      totals: {
        uncachedInputTokens: Math.max(x.uncachedInputTokens, y.uncachedInputTokens),
        cachedInputTokens: Math.max(x.cachedInputTokens, y.cachedInputTokens),
        cacheCreationTokens: Math.max(x.cacheCreationTokens, y.cacheCreationTokens),
        outputTokens: Math.max(x.outputTokens, y.outputTokens),
        reasoningTokens: Math.max(x.reasoningTokens, y.reasoningTokens)
      }
    }
    target.timestampQuality = bestTime.timestampQuality
    target.modelQuality = bestModel.modelQuality
    target.owner = first.owner
    target.fileIndex = first.fileIndex
    target.size += source.size
    source.parent = a
    return a
  }

  const append = (candidate: UsageCandidate, fileIndex: number): void => {
    const index = groups.length
    groups.push({ ...candidate, parent: index, size: 1, owner: index, fileIndex })
    for (const key of candidate.keys) {
      const existing = identities.get(key)
      if (existing !== undefined) {
        merge(index, existing)
      }
      identities.set(key, index)
    }
  }

  for (const [fileIndex, { data }] of pending.entries()) {
    for (const candidate of data.candidates) {
      const learned = models.get(candidate.modelId)
      const fallback = learned === null ? undefined : ANTIGRAVITY_MODEL_IDS[candidate.modelId]
      const model =
        (candidate.modelQuality === 4 ? candidate.record.model : '') ||
        learned ||
        fallback ||
        candidate.record.model ||
        (candidate.modelId > 0 ? `antigravity-model-${candidate.modelId}` : 'antigravity-unknown')
      append(
        {
          ...candidate,
          record: { ...candidate.record, model },
          modelQuality:
            candidate.modelQuality === 4 ? 4 : learned ? 3 : fallback ? 2 : candidate.modelQuality
        },
        fileIndex
      )
    }
  }

  for (const [index, group] of groups.entries()) {
    if (group.parent === index) {
      files[group.fileIndex]!.records.push(withAntigravityRateModel(group.record))
    }
  }
  return files
}
