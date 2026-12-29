import { createRustUsageProcess } from '../usage/rollups/rust-usage-process'
import {
  decodeRustClaudeProjection,
  type RustClaudeProjection
} from './rust-claude-projection-output'

export type RustClaudeProjectionInput = {
  keys: string[]
  timestamps: string[]
  cwds: (string | null)[]
  models: (string | null)[]
  partialTailProducedTurn: boolean
  lineCount: number
  committedLineCount: number
  bytesRead: number
  parsedBytes: number
}

export type RustClaudeProjectionContext = {
  previous: RustClaudeProjection | null
  claimed: boolean[]
  timestamps: [string, string | null, boolean][]
  locations: [string | null, string, string, string | null, string | null][]
  thresholds: [string | null, number | null][]
}

function stringList(value: unknown, nullable: false): string[]
function stringList(value: unknown, nullable: true): (string | null)[]
function stringList(value: unknown, nullable: boolean): (string | null)[] {
  if (!Array.isArray(value)) {
    throw new Error('Invalid Rust Claude identity list.')
  }
  return value.map((entry: unknown) => {
    if (typeof entry === 'string' || (nullable && entry === null)) {
      return entry
    }
    throw new Error('Invalid Rust Claude identity.')
  })
}

function offset(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Invalid Rust Claude byte or line offset.')
  }
  return value
}

function decodeInput(value: unknown): RustClaudeProjectionInput {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('kind' in value) ||
    value.kind !== 'claudeProjectionInput' ||
    !('partialTailProducedTurn' in value) ||
    typeof value.partialTailProducedTurn !== 'boolean'
  ) {
    throw new Error('Invalid Rust Claude projection input.')
  }
  const lineCount = offset('lineCount' in value ? value.lineCount : undefined)
  const committedLineCount = offset(
    'committedLineCount' in value ? value.committedLineCount : undefined
  )
  const bytesRead = offset('bytesRead' in value ? value.bytesRead : undefined)
  const parsedBytes = offset('parsedBytes' in value ? value.parsedBytes : undefined)
  if (
    committedLineCount > lineCount ||
    lineCount - committedLineCount > 1 ||
    parsedBytes > bytesRead ||
    (value.partialTailProducedTurn &&
      (lineCount === committedLineCount || parsedBytes === bytesRead))
  ) {
    throw new Error('Invalid Rust Claude snapshot offsets.')
  }
  return {
    keys: stringList('keys' in value ? value.keys : undefined, false),
    timestamps: stringList('timestamps' in value ? value.timestamps : undefined, false),
    cwds: stringList('cwds' in value ? value.cwds : undefined, true),
    models: stringList('models' in value ? value.models : undefined, true),
    partialTailProducedTurn: value.partialTailProducedTurn,
    lineCount,
    committedLineCount,
    bytesRead,
    parsedBytes
  }
}

const CONTEXT_CHUNK_BYTES = 64 * 1024
const MAX_CONTEXT_BYTES = 256 * 1024 * 1024

export function createRustClaudeProjection(fallbackSessionId: string, inputBytes: number) {
  offset(inputBytes)
  const runtime = createRustUsageProcess({
    args: () => [
      'claude-projection',
      `--fallback-session-id=${fallbackSessionId}`,
      `--input-bytes=${inputBytes}`,
      `--locale=${Intl.DateTimeFormat().resolvedOptions().locale}`
    ],
    label: 'tavro-rust Claude projection',
    emptyResult: () => {
      throw new Error('Claude projection process was not started.')
    },
    decode: decodeRustClaudeProjection
  })
  return {
    write: runtime.write,
    async prepare() {
      return decodeInput(await runtime.requestBatch(['@prepare\n']))
    },
    async project(context: RustClaudeProjectionContext): Promise<RustClaudeProjection> {
      const bytes = Buffer.from(JSON.stringify(context))
      if (bytes.length > MAX_CONTEXT_BYTES) {
        throw new Error('Claude projection context exceeds 256 MiB.')
      }
      await runtime.write(`@project ${bytes.length}\n`)
      for (let index = 0; index < bytes.length; index += CONTEXT_CHUNK_BYTES) {
        await runtime.write(bytes.subarray(index, index + CONTEXT_CHUNK_BYTES))
      }
      return runtime.finalize()
    },
    abort: runtime.abort
  }
}
