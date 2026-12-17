import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => ({
  reads: [] as string[],
  sizes: new Map<string, number>()
}))

vi.mock('./transcript-reader', () => ({
  readNativeChatTranscript: async (_agent: string, sessionId: string) => {
    harness.reads.push(sessionId)
    return { messages: [] }
  }
}))

vi.mock('./session-file-resolver', () => ({
  resolveSessionFilePath: async (_agent: string, sessionId: string) =>
    `/transcripts/${sessionId}.jsonl`
}))

vi.mock('./transcript-filesystem/wsl-transcript-fs-access', () => ({
  wslGatedStat: async (path: string) => ({
    mtimeMs: 1,
    size: harness.sizes.get(path) ?? 0
  })
}))

import {
  clearNativeChatTranscriptCache,
  readNativeChatTranscriptCached,
  TRANSCRIPT_CACHE_IDLE_TTL_MS
} from './transcript-read-cache'

const MIB = 1024 * 1024

beforeEach(() => {
  clearNativeChatTranscriptCache()
  harness.reads.length = 0
  harness.sizes.clear()
})

afterEach(() => {
  vi.useRealTimers()
  clearNativeChatTranscriptCache()
})

describe('native chat transcript read cache budget', () => {
  it('evicts older parsed transcripts once the idle byte budget is exceeded', async () => {
    harness.sizes.set('/transcripts/alpha.jsonl', 30 * MIB)
    harness.sizes.set('/transcripts/beta.jsonl', 30 * MIB)

    await readNativeChatTranscriptCached('claude', 'alpha')
    await readNativeChatTranscriptCached('claude', 'beta')
    expect(harness.reads).toEqual(['alpha', 'beta'])

    // The oldest entry no longer fits beside the 30 MiB newest one under the 48 MiB budget.
    await readNativeChatTranscriptCached('claude', 'alpha')
    expect(harness.reads).toEqual(['alpha', 'beta', 'alpha'])
  })

  it('keeps a single oversized transcript so the active chat does not reparse every read', async () => {
    harness.sizes.set('/transcripts/large.jsonl', 60 * MIB)
    await readNativeChatTranscriptCached('claude', 'large')
    await readNativeChatTranscriptCached('claude', 'large')
    expect(harness.reads).toEqual(['large'])
  })

  it('drops an idle transcript cache entry after the idle TTL', async () => {
    vi.useFakeTimers()
    harness.sizes.set('/transcripts/idle.jsonl', MIB)
    await readNativeChatTranscriptCached('claude', 'idle')
    await Promise.resolve()
    vi.advanceTimersByTime(TRANSCRIPT_CACHE_IDLE_TTL_MS - 1)
    await readNativeChatTranscriptCached('claude', 'idle')
    expect(harness.reads).toEqual(['idle'])

    vi.advanceTimersByTime(TRANSCRIPT_CACHE_IDLE_TTL_MS)
    await readNativeChatTranscriptCached('claude', 'idle')
    expect(harness.reads).toEqual(['idle', 'idle'])
  })
})
