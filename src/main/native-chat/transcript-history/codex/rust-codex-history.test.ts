import { spawnProcess } from '@tavro/process-host'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRustCodexHistory } from './rust-codex-history'
import { readCodexLocalHistory } from './codex-local-history'

function scriptSpawn(script: string): PipedProcessSpawner {
  return (spec) =>
    spawnProcess({
      ...spec,
      program: process.execPath,
      args: ['-e', script]
    })
}

describe('rust-codex-history real subprocess and protocol boundaries', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tavro-rust-codex-history-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('aborts and reaps the real Rust child process when cancelled mid-stream', async () => {
    const controller = new AbortController()
    const rust = createRustCodexHistory(controller.signal)
    const filePath = join(
      dir,
      'rollout-2026-12-09T00-00-00-01a17c7f-6f58-7a73-b87a-a8702ff2da17.jsonl'
    )
    const line0 = '{"type":"session_meta","payload":{"history_mode":"paginated"}}\n'
    await writeFile(filePath, line0)

    async function* slowChunks(): AsyncGenerator<Buffer> {
      yield Buffer.from(line0)
      controller.abort()
      yield Buffer.from(
        '{"ordinal":1,"type":"event_msg","payload":{"type":"task_started","turn_id":"t1"}}\n'
      )
    }

    try {
      await expect(
        rust.streamSegment(
          {
            rolloutId: '01a17c7f-6f58-7a73-b87a-a8702ff2da17',
            paginated: true,
            startOrdinal: 0,
            endOrdinalExclusive: null,
            endByteOffset: null,
            headerDigest: null,
            selected: true,
            mode: 'import'
          },
          slowChunks(),
          () => {}
        )
      ).rejects.toThrow()
    } finally {
      await rust.close()
    }
  })

  it('rejects oversized non-compacted lines and invalid history_base positions via real Rust binary', async () => {
    const badBasePath = join(
      dir,
      'rollout-2026-12-09T00-00-00-01a17c7f-6f58-7a73-b87a-a8702ff2da17.jsonl'
    )
    await writeFile(
      badBasePath,
      `${JSON.stringify({
        type: 'session_meta',
        payload: {
          history_mode: 'paginated',
          history_base: { thread_id: 'invalid', end_ordinal_exclusive: 1, end_byte_offset: 1 }
        }
      })}\n`
    )
    await expect(
      readCodexLocalHistory({
        filePath: badBasePath,
        visit: () => {}
      })
    ).rejects.toThrow('The conversation history position is invalid.')

    const hugePath = join(
      dir,
      'rollout-2026-12-09T00-00-01-01a17c80-30d1-72f0-b84e-002ddfe6fd47.jsonl'
    )
    const huge = `{"type":"event_msg","payload":{"type":"user_message","message":"${'x'.repeat(16 * 1024 * 1024 + 64)}"}}\n`
    await writeFile(hugePath, huge)
    await expect(
      readCodexLocalHistory({
        filePath: hugePath,
        visit: () => {}
      })
    ).rejects.toThrow('Session transcript record exceeds 16777216 byte limit')
  })

  it('rejects malformed or stalled protocol frames without silent fallback', async () => {
    const stalled = createRustCodexHistory(
      undefined,
      scriptSpawn(
        'process.stdin.on("data",(c)=>{if(c.toString("utf8").includes("@segment_chunk"))process.stdout.write(JSON.stringify({kind:"codexBatch",events:[],more:true})+"\\n")})'
      )
    )
    try {
      async function* oneChunk(): AsyncGenerator<Buffer> {
        yield Buffer.from('{"type":"session_meta"}\n')
      }
      await expect(
        stalled.streamSegment(
          {
            rolloutId: 'r1',
            paginated: false,
            startOrdinal: 0,
            endOrdinalExclusive: null,
            endByteOffset: null,
            headerDigest: null,
            selected: true,
            mode: 'import'
          },
          oneChunk(),
          () => {}
        )
      ).rejects.toThrow('Rust Codex history batch made no progress.')
    } finally {
      await stalled.close()
    }

    const truncated = createRustCodexHistory(
      undefined,
      scriptSpawn(
        'process.stdin.on("data",(c)=>{const t=c.toString("utf8");if(t.includes("@header_chunk")||t.includes("@header_eof"))process.stdout.write(JSON.stringify({kind:"codexHeaderNeedMore"})+"\\n")})'
      )
    )
    try {
      async function* empty(): AsyncGenerator<Buffer> {
        yield Buffer.from('   \n')
      }
      await expect(truncated.inspectHeader(empty(), false)).rejects.toThrow(
        'Rust Codex history header did not complete.'
      )
    } finally {
      await truncated.close()
    }
  })

  it('preserves visitIndex across skipped noise lines and keeps CRLF header digests exact', async () => {
    const filePath = join(
      dir,
      'rollout-2026-12-09T00-00-02-01a17c81-30d1-72f0-b84e-002ddfe6fd47.jsonl'
    )
    const lines = [
      '{"type":"session_meta","payload":{"id":"01a17c81-30d1-72f0-b84e-002ddfe6fd47"}}\r\n',
      '{"type":"turn_context","payload":{"model":"o3"}}\r\n',
      '{"type":"event_msg","payload":{"type":"token_count","info":{}}}\r\n',
      '{"type":"event_msg","payload":{"type":"user_message","message":"hello"}}\r\n'
    ]
    await writeFile(filePath, lines.join(''))
    const visited: { lineIndex?: number; line: string }[] = []
    const bytes = await readCodexLocalHistory({
      filePath,
      visit: (line, _fallbackId, _selected, _recordId, lineIndex) => {
        visited.push({ lineIndex, line })
      }
    })
    expect(bytes).toBe(Buffer.byteLength(lines.join('')))
    expect(visited.map((v) => v.lineIndex)).toEqual([0, 3])
    expect(visited[0]?.line.endsWith('\r')).toBe(true)
    expect(visited[1]?.line).toContain('"hello"')
  })
})
