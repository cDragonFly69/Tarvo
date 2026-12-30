import type {
  ClaudeUsageDailyAggregate,
  ClaudeUsageLocationBreakdown,
  ClaudeUsageSession,
  ClaudeUsageTokenTotals
} from './types'

const BLOCK_BYTES = 256 * 1024
const FIRST_BLOCK_BYTES = 16 * 1024
const MAX_TEXT_BYTES = 8 * 1024 * 1024
const MAX_INPUT_BYTES = 256 * 1024 * 1024
const NEW_TEXT = 0xffffffff

const isPositiveU32 = (v: number): boolean => v === v >>> 0 && (v !== 0 || 1 / v > 0)
const sameNumber = (a: number, b: number): boolean =>
  a === b ? a !== 0 || 1 / a === 1 / b : Number.isNaN(a) && Number.isNaN(b)

function locationMatchesSession(l: ClaudeUsageLocationBreakdown, s: ClaudeUsageSession): boolean {
  return (
    !l.longContext &&
    sameNumber(l.turnCount, s.turnCount) &&
    sameNumber(l.inputTokens, s.totalInputTokens) &&
    sameNumber(l.outputTokens, s.totalOutputTokens) &&
    sameNumber(l.cacheReadTokens, s.totalCacheReadTokens) &&
    sameNumber(l.cacheWriteTokens, s.totalCacheWriteTokens) &&
    sameNumber(l.cacheWrite1hTokens, s.totalCacheWrite1hTokens)
  )
}

export class ClaudeMergeFrames {
  private block = Buffer.allocUnsafe(FIRST_BLOCK_BYTES)
  private view = new DataView(this.block.buffer, this.block.byteOffset, this.block.byteLength)
  private offset = 0
  private emittedBytes = 0
  private readonly texts = new Map<string, number>()
  private ready: Buffer[] = []
  private started = false
  private previousTokens: number[] | undefined
  private readonly sessionTexts: (string | null | undefined)[] = []
  private readonly locations = new Map<
    string,
    { id: number; label: string; repo: string | null; worktree: string | null }
  >()
  private locationCount = 0

  private start(): void {
    if (!this.started) {
      this.started = true
      this.ready.push(Buffer.from([0x54, 0x43, 0x4d, 2]))
      this.emittedBytes = 4
    }
  }

  private reserve(size: number): void {
    if (this.offset + size <= this.block.length) {
      return
    }
    this.ready.push(this.block.subarray(0, this.offset))
    this.emittedBytes += this.offset
    if (this.emittedBytes + size > MAX_INPUT_BYTES) {
      throw new Error('Claude merge input exceeds 256 MiB.')
    }
    this.block = Buffer.allocUnsafe(Math.max(BLOCK_BYTES, size))
    this.view = new DataView(this.block.buffer, this.block.byteOffset, this.block.byteLength)
    this.offset = 0
  }

  private byte(value: number): void {
    this.reserve(1)
    this.block[this.offset++] = value
  }

  private integer(value: number): void {
    this.reserve(5)
    let remaining = value
    let offset = this.offset
    while (remaining >= 128) {
      this.block[offset++] = (remaining & 127) | 128
      remaining >>>= 7
    }
    this.block[offset++] = remaining
    this.offset = offset
  }

  private count(value: number): void {
    if (isPositiveU32(value) && value !== NEW_TEXT) {
      this.integer(value)
    } else {
      this.integer(NEW_TEXT)
      this.reserve(8)
      this.view.setFloat64(this.offset, value, true)
      this.offset += 8
    }
  }

  private writeValidatedUtf8(value: string): void {
    if (!value.isWellFormed()) {
      throw new Error('Claude merge text contains an unpaired surrogate.')
    }
    const size = Buffer.byteLength(value)
    if (size > MAX_TEXT_BYTES) {
      throw new Error('Claude merge text exceeds 8 MiB.')
    }
    this.integer(size)
    this.reserve(size)
    this.block.write(value, this.offset, size, 'utf8')
    this.offset += size
  }

  private rawText(value: string): void {
    const len = value.length
    if (len < 128) {
      this.reserve(len + 1)
      const start = this.offset + 1
      let i = 0
      for (; i < len; i++) {
        const code = value.charCodeAt(i)
        if (code >= 128) {
          break
        }
        this.block[start + i] = code
      }
      if (i === len) {
        this.block[this.offset] = len
        this.offset = start + len
        return
      }
    }
    this.writeValidatedUtf8(value)
  }

  private text(value: string | null): void {
    if (value === null) {
      this.byte(0)
      return
    }
    const existing = this.texts.get(value)
    if (existing !== undefined) {
      this.integer(existing)
      return
    }
    this.integer(NEW_TEXT)
    this.writeValidatedUtf8(value)
    this.texts.set(value, this.texts.size + 1)
  }

  private tokens(v: ClaudeUsageTokenTotals): void {
    this.tokenValues(
      v.inputTokens,
      v.outputTokens,
      v.cacheReadTokens,
      v.cacheWriteTokens,
      v.cacheWrite1hTokens
    )
  }

  private tokenValues(a: number, b: number, c: number, d: number, e: number): void {
    const prev = this.previousTokens
    if (
      prev &&
      sameNumber(prev[0], a) &&
      sameNumber(prev[1], b) &&
      sameNumber(prev[2], c) &&
      sameNumber(prev[3], d) &&
      sameNumber(prev[4], e)
    ) {
      this.byte(0)
      return
    }
    const vals = prev ?? (this.previousTokens = [0, 0, 0, 0, 0])
    vals[0] = a
    vals[1] = b
    vals[2] = c
    vals[3] = d
    vals[4] = e
    const asU32 =
      isPositiveU32(a) &&
      isPositiveU32(b) &&
      isPositiveU32(c) &&
      isPositiveU32(d) &&
      isPositiveU32(e)
    this.reserve(asU32 ? 21 : 41)
    this.block[this.offset++] = asU32 ? 2 : 1
    if (asU32) {
      this.view.setUint32(this.offset, a, true)
      this.view.setUint32(this.offset + 4, b, true)
      this.view.setUint32(this.offset + 8, c, true)
      this.view.setUint32(this.offset + 12, d, true)
      this.view.setUint32(this.offset + 16, e, true)
      this.offset += 20
    } else {
      this.view.setFloat64(this.offset, a, true)
      this.view.setFloat64(this.offset + 8, b, true)
      this.view.setFloat64(this.offset + 16, c, true)
      this.view.setFloat64(this.offset + 24, d, true)
      this.view.setFloat64(this.offset + 32, e, true)
      this.offset += 40
    }
  }

  private long(value: ClaudeUsageTokenTotals | undefined): void {
    this.byte(value ? 1 : 0)
    if (value) {
      this.tokens(value)
    }
  }

  private sessionText(index: number, value: string | null): number {
    if (this.sessionTexts[index] === value) {
      return 0
    }
    this.text(value)
    this.sessionTexts[index] = value
    return 1 << index
  }

  private locationMetadata(value: ClaudeUsageLocationBreakdown): void {
    const existing = this.locations.get(value.locationKey)
    if (
      existing &&
      existing.label === value.projectLabel &&
      existing.repo === value.repoId &&
      existing.worktree === value.worktreeId
    ) {
      this.integer(existing.id)
      return
    }
    this.byte(0)
    this.text(value.locationKey)
    this.text(value.projectLabel)
    this.text(value.repoId)
    this.text(value.worktreeId)
    this.locations.set(value.locationKey, {
      id: ++this.locationCount,
      label: value.projectLabel,
      repo: value.repoId,
      worktree: value.worktreeId
    })
  }

  session(value: ClaudeUsageSession): void {
    this.start()
    this.byte(1)
    this.rawText(value.sessionId)
    this.reserve(1)
    const maskBlock = this.block
    const maskOffset = this.offset++
    const sameTs = value.firstTimestamp === value.lastTimestamp
    let mask = (sameTs ? 1 : 0) | this.sessionText(1, value.firstTimestamp)
    if (sameTs) {
      this.sessionTexts[2] = value.firstTimestamp
    } else {
      mask |= this.sessionText(2, value.lastTimestamp)
    }
    maskBlock[maskOffset] =
      mask |
      this.sessionText(3, value.model) |
      this.sessionText(4, value.lastCwd) |
      this.sessionText(5, value.lastGitBranch) |
      this.sessionText(6, value.primaryWorktreeId) |
      this.sessionText(7, value.primaryRepoId)
    this.count(value.turnCount)
    this.tokenValues(
      value.totalInputTokens,
      value.totalOutputTokens,
      value.totalCacheReadTokens,
      value.totalCacheWriteTokens,
      value.totalCacheWrite1hTokens
    )
    const locs = value.locationBreakdown
    this.integer(locs.length)
    for (const location of locs) {
      this.locationMetadata(location)
      if (locs.length === 1 && locationMatchesSession(location, value)) {
        this.byte(0)
      } else {
        this.byte(1)
        this.count(location.turnCount)
        this.tokens(location)
        this.long(location.longContext)
      }
    }
  }

  daily(value: ClaudeUsageDailyAggregate): void {
    this.start()
    this.byte(2)
    this.text(value.day)
    this.text(value.model)
    this.text(value.projectKey)
    this.text(value.projectLabel)
    this.text(value.repoId)
    this.text(value.worktreeId)
    this.count(value.turnCount)
    this.count(value.zeroCacheReadTurnCount)
    this.tokens(value)
    this.long(value.longContext)
  }

  *drain(): Generator<Buffer> {
    if (this.ready.length) {
      yield* this.ready
      this.ready = []
    }
  }

  get hasFrames(): boolean {
    return this.ready.length > 0
  }

  *finish(): Generator<Buffer> {
    if (this.started) {
      this.byte(0)
    }
    yield* this.drain()
    if (this.offset) {
      yield this.block.subarray(0, this.offset)
    }
  }
}
