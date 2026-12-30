import type {
  ClaudeUsageDailyAggregate,
  ClaudeUsageLocationBreakdown,
  ClaudeUsageSession,
  ClaudeUsageTokenTotals
} from './types'
import type { ClaudeReportRollups } from './rust-claude-rollups'

const NULL_TEXT = 0xffffffff

class RollupOutput {
  private offset = 0
  private readonly view: DataView
  private readonly texts: string[]

  constructor(private readonly bytes: Buffer) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (!this.take(4).equals(Buffer.from([0x54, 0x43, 0x4f, 1]))) {
      throw new Error('Unsupported Rust Claude rollup protocol.')
    }
    const texts: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(this.take(this.integer()))
    )
    if (!Array.isArray(texts) || texts.some((value) => typeof value !== 'string')) {
      throw new Error('Invalid Rust Claude rollup text table.')
    }
    this.texts = texts
  }

  private advance(size: number): number {
    const start = this.offset
    this.offset += size
    if (this.offset > this.bytes.length) {
      throw new Error('Truncated Rust Claude rollup output.')
    }
    return start
  }

  private take(size: number): Buffer {
    const start = this.advance(size)
    return this.bytes.subarray(start, this.offset)
  }

  private integer(): number {
    return this.view.getUint32(this.advance(4), true)
  }

  private number(): number {
    const value = this.view.getFloat64(this.advance(8), true)
    if (!Number.isFinite(value)) {
      throw new Error('Invalid Rust Claude rollup number.')
    }
    return value
  }

  private count(): number {
    const value = this.number()
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('Invalid Rust Claude rollup count.')
    }
    return value
  }

  private nullable(): string | null {
    const index = this.integer()
    if (index === NULL_TEXT) {
      return null
    }
    const value = this.texts[index]
    if (value === undefined) {
      throw new Error('Invalid Rust Claude rollup text reference.')
    }
    return value
  }

  private text(): string {
    const value = this.nullable()
    if (value === null) {
      throw new Error('Null required Rust Claude rollup text.')
    }
    return value
  }

  private tokens(): ClaudeUsageTokenTotals {
    return {
      inputTokens: this.number(),
      outputTokens: this.number(),
      cacheReadTokens: this.number(),
      cacheWriteTokens: this.number(),
      cacheWrite1hTokens: this.number()
    }
  }

  private long<T extends ClaudeUsageTokenTotals & { longContext?: ClaudeUsageTokenTotals }>(
    row: T
  ): T {
    const marker = this.bytes[this.advance(1)]
    if (marker === 1) {
      row.longContext = this.tokens()
      return row
    } else if (marker !== 0) {
      throw new Error('Invalid Rust Claude rollup long-context marker.')
    }
    return row
  }

  private location(): ClaudeUsageLocationBreakdown {
    return this.long({
      locationKey: this.text(),
      projectLabel: this.text(),
      repoId: this.nullable(),
      worktreeId: this.nullable(),
      turnCount: this.count(),
      inputTokens: this.number(),
      outputTokens: this.number(),
      cacheReadTokens: this.number(),
      cacheWriteTokens: this.number(),
      cacheWrite1hTokens: this.number()
    })
  }

  private session(): ClaudeUsageSession {
    return {
      sessionId: this.text(),
      firstTimestamp: this.text(),
      lastTimestamp: this.text(),
      model: this.nullable(),
      lastCwd: this.nullable(),
      lastGitBranch: this.nullable(),
      primaryWorktreeId: this.nullable(),
      primaryRepoId: this.nullable(),
      turnCount: this.count(),
      totalInputTokens: this.number(),
      totalOutputTokens: this.number(),
      totalCacheReadTokens: this.number(),
      totalCacheWriteTokens: this.number(),
      totalCacheWrite1hTokens: this.number(),
      locationBreakdown: this.rows(65, () => this.location())
    }
  }

  private daily(): ClaudeUsageDailyAggregate {
    return this.long({
      day: this.text(),
      model: this.nullable(),
      projectKey: this.text(),
      projectLabel: this.text(),
      repoId: this.nullable(),
      worktreeId: this.nullable(),
      turnCount: this.count(),
      zeroCacheReadTurnCount: this.count(),
      inputTokens: this.number(),
      outputTokens: this.number(),
      cacheReadTokens: this.number(),
      cacheWriteTokens: this.number(),
      cacheWrite1hTokens: this.number()
    })
  }

  private rows<T>(minimumBytes: number, read: () => T): T[] {
    const count = this.integer()
    if (count > (this.bytes.length - this.offset) / minimumBytes) {
      throw new Error('Invalid Rust Claude rollup row count.')
    }
    const rows: T[] = []
    for (let index = 0; index < count; index++) {
      rows.push(read())
    }
    return rows
  }

  result(): ClaudeReportRollups {
    const result = {
      sessions: this.rows(84, () => this.session()),
      dailyAggregates: this.rows(81, () => this.daily()),
      hourlyAggregates: this.rows(81, () => this.daily())
    }
    if (this.bytes.length !== this.offset + 1 || this.bytes[this.offset] !== 10) {
      throw new Error('Invalid Rust Claude rollup terminator.')
    }
    return result
  }
}

export function decodeRustClaudeRollups(raw: Buffer): ClaudeReportRollups {
  return new RollupOutput(raw).result()
}
