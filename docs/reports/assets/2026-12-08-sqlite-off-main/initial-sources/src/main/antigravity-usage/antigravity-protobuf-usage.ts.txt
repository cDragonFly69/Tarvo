// Ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7
// apps/server/src/provider/Drivers/antigravityUsageReader.ts (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.

import {
  isConcreteAntigravityModel,
  type AntigravityTokenTotals,
  type AntigravityUsageRecord,
  type UsageCandidate
} from './antigravity-model-ids'

type FieldValue = number | bigint | Uint8Array
type Fields = Map<number, FieldValue[]>

export type AntigravityMetadata = {
  model: string
  modelId: number
  timestampMs: number | null
  usages: Fields[]
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

export const ROOT_FIELDS: ReadonlySet<number> = new Set([1])
export const GEN_FIELDS: ReadonlySet<number> = new Set([3, 4, 9, 17, 19, 21])
export const STEP_FIELDS: ReadonlySet<number> = new Set([1, 8, 9, 24, 28])
export const STEP_MODEL_FIELDS: ReadonlySet<number> = new Set([1, 8, 12])
export const USAGE_FIELDS: ReadonlySet<number> = new Set([1, 2, 3, 4, 5, 7, 9, 10, 11, 12])
export const RETRY_FIELDS: ReadonlySet<number> = new Set([2])
export const TIME_WRAPPER_FIELDS: ReadonlySet<number> = new Set([4])
export const TIMESTAMP_FIELDS: ReadonlySet<number> = new Set([1, 2])
export const TRAJECTORY_FIELDS: ReadonlySet<number> = new Set([2])

export function decodeProtobufFields(bytes: Uint8Array, wanted?: ReadonlySet<number>): Fields {
  let offset = 0
  const result: Fields = new Map()
  const varint = (): number | bigint => {
    const first = bytes[offset++]
    if (first === undefined) {
      throw new Error('Invalid Antigravity protobuf varint')
    }
    if (first < 128) {
      return first
    }
    let value = BigInt(first & 127)
    for (let shift = 7n; shift < 70n; shift += 7n) {
      const byte = bytes[offset++]
      if (byte === undefined || (shift === 63n && byte > 1)) {
        throw new Error('Invalid Antigravity protobuf varint')
      }
      value |= BigInt(byte & 127) << shift
      if (byte < 128) {
        return value > BigInt(Number.MAX_SAFE_INTEGER) ? value : Number(value)
      }
    }
    throw new Error('Invalid Antigravity protobuf varint')
  }
  while (offset < bytes.length) {
    const tag = varint()
    if (typeof tag !== 'number') {
      throw new Error('Invalid protobuf field')
    }
    const number = Math.floor(tag / 8)
    const wire = tag % 8
    if (number === 0) {
      throw new Error('Invalid protobuf field')
    }
    let value: FieldValue
    if (wire === 0) {
      value = varint()
    } else if (wire === 1 || wire === 5 || wire === 2) {
      const length = wire === 2 ? varint() : wire === 1 ? 8 : 4
      if (typeof length !== 'number') {
        throw new Error('Invalid protobuf field length')
      }
      if (length > bytes.length - offset) {
        throw new Error('Truncated protobuf field')
      }
      if (wire !== 2 || (wanted !== undefined && !wanted.has(number))) {
        offset += length
        continue
      }
      value = bytes.subarray(offset, offset + length)
      offset += length
    } else {
      throw new Error('Unsupported protobuf wire type')
    }
    if (wanted !== undefined && !wanted.has(number)) {
      continue
    }
    const entries = result.get(number)
    if (entries === undefined) {
      result.set(number, [value])
    } else {
      entries.push(value)
    }
  }
  return result
}

const numberAt = (value: Fields, key: number): number => {
  const entry = value.get(key)?.[0]
  return typeof entry === 'number' ? entry : 0
}

const bytesAt = (value: Fields, key: number): Uint8Array | undefined => {
  const entry = value.get(key)?.[0]
  return entry instanceof Uint8Array ? entry : undefined
}

export const nestedProtobuf = (
  value: Fields,
  key: number,
  wanted?: ReadonlySet<number>
): Fields => {
  const bytes = bytesAt(value, key)
  return bytes === undefined ? new Map<number, FieldValue[]>() : decodeProtobufFields(bytes, wanted)
}

const textAt = (value: Fields, key: number): string => {
  const bytes = bytesAt(value, key)
  return bytes === undefined ? '' : utf8Decoder.decode(bytes).trim()
}

export const protobufTimestamp = (value: Fields): number | null => {
  const seconds = numberAt(value, 1)
  return seconds > 0 ? seconds * 1000 + Math.floor(numberAt(value, 2) / 1_000_000) : null
}

function normalizeModelName(name: string): string {
  if (!name) {
    return ''
  }
  const normalized = name
    .toLowerCase()
    .replace(/\s*\(([^)]*)\)\s*$/, '-$1')
    .replace(/\s+/g, '-')
  if (normalized.startsWith('claude-')) {
    return normalized
      .replace(/^claude-(\d+(?:\.\d+)?)-(sonnet|opus|haiku)/, 'claude-$2-$1')
      .replaceAll('.', '-')
  }
  return normalized
}

export function decodeAntigravityMetadata(bytes: Uint8Array, step: boolean): AntigravityMetadata {
  const root = decodeProtobufFields(bytes, step ? STEP_FIELDS : ROOT_FIELDS)
  if (!step && bytesAt(root, 1) === undefined) {
    throw new Error('Missing Antigravity generation metadata')
  }
  const data = step ? root : nestedProtobuf(root, 1, GEN_FIELDS)
  const model = step ? nestedProtobuf(data, 24, STEP_MODEL_FIELDS) : data
  const usage = bytesAt(data, step ? 9 : 4)
  // Copy the usage bytes: subarrays kept in usages would hold each row's whole blob alive.
  const primaryUsage =
    usage === undefined ? undefined : decodeProtobufFields(usage.slice(), USAGE_FIELDS)
  const usages = primaryUsage === undefined ? [] : [primaryUsage]
  for (const retry of data.get(step ? 28 : 17) ?? []) {
    if (!(retry instanceof Uint8Array)) {
      throw new Error('Invalid retry metadata')
    }
    const retryUsage = bytesAt(decodeProtobufFields(retry, RETRY_FIELDS), 2)
    if (retryUsage !== undefined) {
      usages.push(decodeProtobufFields(retryUsage.slice(), USAGE_FIELDS))
    }
  }
  const names = [textAt(model, step ? 12 : 19), textAt(model, step ? 8 : 21)].map(
    normalizeModelName
  )
  return {
    model:
      names.find(isConcreteAntigravityModel) ??
      names.find((name) => name && !/^model[_-]/.test(name)) ??
      '',
    modelId:
      numberAt(model, step ? 1 : 3) || (primaryUsage === undefined ? 0 : numberAt(primaryUsage, 1)),
    timestampMs: step
      ? (protobufTimestamp(nestedProtobuf(data, 8, TIMESTAMP_FIELDS)) ??
        protobufTimestamp(nestedProtobuf(data, 1, TIMESTAMP_FIELDS)))
      : protobufTimestamp(
          nestedProtobuf(nestedProtobuf(data, 9, TIME_WRAPPER_FIELDS), 4, TIMESTAMP_FIELDS)
        ),
    usages
  }
}

export function extractAntigravityUsageCandidates(
  sessionId: string,
  generations: readonly { idx: number; entry: AntigravityMetadata }[],
  steps: readonly { idx: number; entry: AntigravityMetadata }[],
  trajectoryTimestamp: number | null,
  fallbackTimestamp: number
): UsageCandidate[] {
  const records: UsageCandidate[] = []
  const generationModels = new Map(generations.map(({ idx, entry }) => [idx, entry]))
  for (const [source, entries] of [
    ['step', steps],
    ['generation', generations]
  ] as const) {
    for (const [index, { idx, entry }] of entries.entries()) {
      for (const [usageIndex, usage] of entry.usages.entries()) {
        const modelId = numberAt(usage, 1) || entry.modelId
        const generation = source === 'step' ? generationModels.get(idx) : undefined
        const matches = (meta: AntigravityMetadata): boolean =>
          modelId === 0 || meta.modelId === modelId
        const model =
          matches(entry) && entry.model
            ? entry.model
            : generation && matches(generation)
              ? generation.model
              : ''
        const outputTokens = Math.max(numberAt(usage, 3), numberAt(usage, 9) + numberAt(usage, 10))
        const totals: AntigravityTokenTotals = {
          uncachedInputTokens: numberAt(usage, 2),
          cachedInputTokens: numberAt(usage, 5),
          cacheCreationTokens: numberAt(usage, 4),
          outputTokens,
          reasoningTokens: Math.min(outputTokens, numberAt(usage, 9))
        }
        if (
          totals.uncachedInputTokens +
            totals.cachedInputTokens +
            totals.cacheCreationTokens +
            outputTokens ===
          0
        ) {
          continue
        }
        const keys = ([11, 12, 7] as const).flatMap((key) => {
          const id = textAt(usage, key)
          return id ? [`antigravity:${key}:${id}`] : []
        })
        const record: AntigravityUsageRecord = {
          provider: 'antigravity',
          sessionId,
          timestampMs: entry.timestampMs ?? trajectoryTimestamp ?? fallbackTimestamp,
          model,
          totals,
          reportedCostUsd: null,
          speed: 'standard',
          dedupeKey: keys[0] ?? `antigravity:${sessionId}:${source}:${index}:${usageIndex}`
        }
        records.push({
          record,
          modelId,
          modelQuality: isConcreteAntigravityModel(model) ? 4 : model ? 1 : 0,
          keys,
          timestampQuality: entry.timestampMs !== null ? 2 : trajectoryTimestamp !== null ? 1 : 0
        })
      }
    }
  }
  return records
}
