import type { AntigravityUsageRecord, UsageCandidate } from './antigravity-model-ids'
import type { AntigravityUsageFile } from './antigravity-usage-cache'
import type {
  AntigravityExternalReadOutcome,
  AntigravityExternalRustResult
} from './rust-antigravity-usage-codec'

export function parseAntigravityExternalBinaryResponse(raw: Buffer): AntigravityExternalRustResult {
  if (raw.length < 5 || raw[0] !== 0x54 || raw[1] !== 0x41 || raw[2] !== 0x47 || raw[3] !== 0x01) {
    throw new Error('Invalid Rust Antigravity binary response header.')
  }
  let offset = 4

  const readVarint = (): number => {
    let result = 0
    let factor = 1
    for (let i = 0; i < 8; i += 1) {
      if (offset >= raw.length) {
        throw new Error('Truncated Rust Antigravity binary varint.')
      }
      const byte = raw[offset]!
      offset += 1
      result += (byte & 0x7f) * factor
      if (byte < 0x80) {
        if (!Number.isSafeInteger(result)) {
          throw new Error('Unsafe integer in Rust Antigravity binary response.')
        }
        return result
      }
      factor *= 128
    }
    throw new Error('Overflow in Rust Antigravity binary varint.')
  }

  const readByte = (): number => {
    if (offset >= raw.length) {
      throw new Error('Truncated Rust Antigravity binary byte.')
    }
    const byte = raw[offset]!
    offset += 1
    return byte
  }

  const readF64 = (): number => {
    if (offset + 8 > raw.length) {
      throw new Error('Truncated Rust Antigravity binary float.')
    }
    const value = raw.readDoubleLE(offset)
    offset += 8
    if (!Number.isFinite(value)) {
      throw new Error('Non-finite float in Rust Antigravity binary response.')
    }
    return value
  }

  const stringCount = readVarint()
  const strings: string[] = Array.from({ length: stringCount })
  for (let i = 0; i < stringCount; i += 1) {
    const byteLen = readVarint()
    if (offset + byteLen > raw.length) {
      throw new Error('Truncated Rust Antigravity binary string.')
    }
    strings[i] = raw.toString('utf8', offset, offset + byteLen)
    offset += byteLen
  }

  const stringAt = (index: number): string => {
    if (index >= strings.length) {
      throw new Error('Out-of-bounds string index in Rust Antigravity binary response.')
    }
    return strings[index]!
  }

  const decodeRecord = (): AntigravityUsageRecord => {
    const sessionId = stringAt(readVarint())
    const timestampMs = readF64()
    const model = stringAt(readVarint())
    const rateModelPlus1 = readVarint()
    const uncachedInputTokens = readVarint()
    const cachedInputTokens = readVarint()
    const cacheCreationTokens = readVarint()
    const outputTokens = readVarint()
    const reasoningTokens = readVarint()
    const recFlags = readByte()
    const reportedCostUsd = (recFlags & 1) !== 0 ? readF64() : null
    const dedupeKey = (recFlags & 2) !== 0 ? stringAt(readVarint()) : null
    return {
      provider: 'antigravity',
      sessionId,
      timestampMs,
      model,
      ...(rateModelPlus1 > 0 ? { rateModel: stringAt(rateModelPlus1 - 1) } : {}),
      totals: {
        uncachedInputTokens,
        cachedInputTokens,
        cacheCreationTokens,
        outputTokens,
        reasoningTokens
      },
      reportedCostUsd,
      speed: 'standard',
      dedupeKey
    }
  }

  const readCount = readVarint()
  const readResults: AntigravityExternalReadOutcome[] = Array.from({ length: readCount })
  for (let i = 0; i < readCount; i += 1) {
    const index = readVarint()
    const flags = readByte()
    const ok = (flags & 1) !== 0
    const hasData = (flags & 2) !== 0
    const dataNonNull = (flags & 4) !== 0
    if (!hasData) {
      readResults[i] = { index, ok }
      continue
    }
    if (!dataNonNull) {
      readResults[i] = { index, ok, data: null }
      continue
    }
    const modelCount = readVarint()
    const models = new Map<number, string | null>()
    for (let m = 0; m < modelCount; m += 1) {
      const modelId = readVarint()
      const namePlus1 = readVarint()
      models.set(modelId, namePlus1 > 0 ? stringAt(namePlus1 - 1) : null)
    }
    const candidateCount = readVarint()
    const candidates: UsageCandidate[] = Array.from({ length: candidateCount })
    for (let c = 0; c < candidateCount; c += 1) {
      const record = decodeRecord()
      const modelId = readVarint()
      const modelQuality = readByte()
      const timestampQuality = readByte()
      const keyCount = readVarint()
      const keys: string[] = Array.from({ length: keyCount })
      for (let k = 0; k < keyCount; k += 1) {
        keys[k] = stringAt(readVarint())
      }
      candidates[c] = { record, modelId, modelQuality, keys, timestampQuality }
    }
    readResults[i] = { index, ok, data: { candidates, models } }
  }

  const fileCount = readVarint()
  const files: AntigravityUsageFile[] = Array.from({ length: fileCount })
  for (let i = 0; i < fileCount; i += 1) {
    const root = stringAt(readVarint())
    const path = stringAt(readVarint())
    const recordCount = readVarint()
    const records: AntigravityUsageRecord[] = Array.from({ length: recordCount })
    for (let r = 0; r < recordCount; r += 1) {
      records[r] = decodeRecord()
    }
    files[i] = { root, path, records }
  }

  if (offset !== raw.length) {
    throw new Error('Trailing bytes in Rust Antigravity binary response.')
  }
  return { readResults, files }
}
