import type {
  ClaudeUsageDailyAggregate,
  ClaudeUsageSession,
  ClaudeUsageTokenTotals,
  ClaudeUsageLocationBreakdown
} from './types'

const BLOCK_BYTES = 64 * 1024
const FIRST_BLOCK_BYTES = 1024
const MAX_TEXT_BYTES = 8 * 1024 * 1024
const MAX_INPUT_BYTES = 256 * 1024 * 1024
const NEW_TEXT = 0xffffffff

export class ClaudeMergeFrames {
  private block = Buffer.allocUnsafe(FIRST_BLOCK_BYTES)
  private view = new DataView(this.block.buffer, this.block.byteOffset, this.block.byteLength)
  private offset = 0
  private emittedBytes = 0
  private readonly texts = new Map<string, number>()
  private ready: Buffer[] = []
  private started = false
  private previousTokens: number[] | undefined
  private readonly sessionTexts: (string | null)[] = []
  private readonly locations = new Map<
    string,
    { id: number; label: string; repo: string | null; worktree: string | null }
  >()
  private locationCount = 0

  private start(): void {
    if (this.started) {
      return
    }
    this.started = true
    this.ready.push(Buffer.from([0x54, 0x43, 0x4d, 1]))
    this.emittedBytes = 4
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
    if (value < 128) {
      this.block[this.offset++] = value
      return
    }
    if (value < 16384) {
      this.block[this.offset++] = (value & 127) | 128
      this.block[this.offset++] = value >>> 7
      return
    }
    let remaining = value
    let offset = this.offset
    while (remaining >= 128) {
      this.block[offset++] = (remaining & 127) | 128
      remaining >>>= 7
    }
    this.block[offset++] = remaining
    this.offset = offset
  }

  private number(value: number): void {
    this.reserve(8)
    this.view.setFloat64(this.offset, value, true)
    this.offset += 8
  }

  private count(value: number): void {
    if (value === value >>> 0 && value !== NEW_TEXT) {
      this.integer(value)
    } else {
      this.integer(NEW_TEXT)
      this.number(value)
    }
  }

  private text(value: string | null): void {
    if (value === null) {
      this.integer(0)
      return
    }
    const existing = this.texts.get(value)
    if (existing !== undefined) {
      this.integer(existing)
      return
    }
    const size = Buffer.byteLength(value)
    if (!value.isWellFormed()) {
      throw new Error('Claude merge text contains an unpaired surrogate.')
    }
    if (size > MAX_TEXT_BYTES) {
      throw new Error('Claude merge text exceeds 8 MiB.')
    }
    this.texts.set(value, this.texts.size + 1)
    this.integer(NEW_TEXT)
    this.integer(size)
    this.reserve(size)
    this.block.write(value, this.offset, size, 'utf8')
    this.offset += size
  }

  private tokens(value: ClaudeUsageTokenTotals): void {
    this.tokenValues(
      value.inputTokens,
      value.outputTokens,
      value.cacheReadTokens,
      value.cacheWriteTokens,
      value.cacheWrite1hTokens
    )
  }

  private tokenValues(
    input: number,
    output: number,
    read: number,
    write: number,
    write1h: number
  ): void {
    const previous = this.previousTokens
    if (
      previous &&
      Object.is(previous[0], input) &&
      Object.is(previous[1], output) &&
      Object.is(previous[2], read) &&
      Object.is(previous[3], write) &&
      Object.is(previous[4], write1h)
    ) {
      this.byte(0)
      return
    }
    this.byte(1)
    this.reserve(40)
    this.view.setFloat64(this.offset, input, true)
    this.view.setFloat64(this.offset + 8, output, true)
    this.view.setFloat64(this.offset + 16, read, true)
    this.view.setFloat64(this.offset + 24, write, true)
    this.view.setFloat64(this.offset + 32, write1h, true)
    this.offset += 40
    if (previous) {
      previous[0] = input
      previous[1] = output
      previous[2] = read
      previous[3] = write
      previous[4] = write1h
    } else {
      this.previousTokens = [input, output, read, write, write1h]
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
    this.integer(0)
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
    this.reserve(1)
    const maskBlock = this.block,
      maskOffset = this.offset++
    maskBlock[maskOffset] =
      this.sessionText(0, value.sessionId) |
      this.sessionText(1, value.firstTimestamp) |
      this.sessionText(2, value.lastTimestamp) |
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
    this.integer(value.locationBreakdown.length)
    for (const location of value.locationBreakdown) {
      this.locationMetadata(location)
      this.count(location.turnCount)
      this.tokens(location)
      this.long(location.longContext)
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
