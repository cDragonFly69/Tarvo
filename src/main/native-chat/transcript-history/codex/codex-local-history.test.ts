import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { decodeCodexTranscriptLine } from '../../transcript-decoding/transcript-line-decoders-codex'
import { readCodexLocalHistory } from './codex-local-history'

const parentId = '11111111-1111-4111-8111-111111111111'
const childId = '22222222-2222-4222-8222-222222222222'

type FixtureSessionMetadata = {
  ordinal: number
  type: 'session_meta'
  payload: {
    id: string
    history_mode: 'paginated'
    note?: string
    history_base?: {
      thread_id: string
      end_ordinal_exclusive: number
      end_byte_offset: number
    }
  }
}

type FixtureCompletedAnswer = {
  ordinal: number
  type: 'event_msg'
  payload: {
    type: 'item_completed'
    item: { type: 'AgentMessage'; id: string; content: [{ type: 'Text'; text: string }] }
  }
}

type FixtureRecord = FixtureSessionMetadata | FixtureCompletedAnswer

function line(record: FixtureRecord): string {
  return `${JSON.stringify(record)}\n`
}

function completedAnswer(ordinal: number, id: string, text: string): FixtureCompletedAnswer {
  return {
    ordinal,
    type: 'event_msg',
    payload: {
      type: 'item_completed',
      item: { type: 'AgentMessage', id, content: [{ type: 'Text', text }] }
    }
  }
}

it('preserves an escaped Codex answer identity inside the compressed ancestor prefix', async () => {
  const account = await mkdtemp(join(tmpdir(), 'tavro-codex-prefix-42a-'))
  try {
    const sessions = join(account, 'sessions')
    const archive = join(account, 'archived_sessions')
    await Promise.all([mkdir(sessions), mkdir(archive)])

    // JSON.stringify emits valid escaped JSON for this lone UTF-16 code unit.
    const inheritedId = 'fixture-\ud800\u0085'
    const inheritedText = '\u0085祖先正文\u0085'
    const childItemId = 'fixture-child'
    const childText = '当前正文'
    const prefix =
      line({
        ordinal: 0,
        type: 'session_meta',
        payload: { id: parentId, history_mode: 'paginated', note: '\udfff' }
      }) + line(completedAnswer(1, inheritedId, inheritedText))
    const suffix = line(completedAnswer(2, 'fixture-late-parent', '父会话的后续不属于分叉'))
    const child =
      line({
        ordinal: 2,
        type: 'session_meta',
        payload: {
          id: childId,
          history_mode: 'paginated',
          history_base: {
            thread_id: parentId,
            end_ordinal_exclusive: 2,
            end_byte_offset: Buffer.byteLength(prefix)
          }
        }
      }) + line(completedAnswer(3, childItemId, childText))

    const archivedPath = join(archive, `rollout-2026-12-10T00-00-00-${parentId}.jsonl.zst`)
    const childPath = join(sessions, `rollout-2026-12-10T00-00-00-${childId}.jsonl`)
    await Promise.all([
      writeFile(archivedPath, zstdCompressSync(Buffer.from(prefix.concat(suffix)))),
      writeFile(childPath, child)
    ])

    const visible: {
      selected: boolean
      recordId: string | undefined
      message: NonNullable<ReturnType<typeof decodeCodexTranscriptLine>>
    }[] = []
    const consumed = await readCodexLocalHistory({
      filePath: childPath,
      roots: [sessions],
      visit: (wire, fallbackId, selected, recordId) => {
        const message = decodeCodexTranscriptLine(wire, fallbackId, { historyImport: true })
        if (message) {
          visible.push({ selected, recordId, message })
        }
      }
    })

    expect(visible).toEqual([
      {
        selected: false,
        recordId: `${parentId}:${inheritedId}`,
        message: {
          id: inheritedId,
          role: 'assistant',
          blocks: [{ type: 'text', text: inheritedText }],
          timestamp: null,
          source: 'transcript'
        }
      },
      {
        selected: true,
        recordId: `${childId}:${childItemId}`,
        message: {
          id: childItemId,
          role: 'assistant',
          blocks: [{ type: 'text', text: childText }],
          timestamp: null,
          source: 'transcript'
        }
      }
    ])
    expect(consumed).toBe(Buffer.byteLength(prefix) + Buffer.byteLength(child))
  } finally {
    await rm(account, { recursive: true, force: true })
  }
})
