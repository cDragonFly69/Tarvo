import { spawnProcess } from '@tavro/process-host'
import type { ChildProcessByStdio } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, type Writable } from 'node:stream'
import { expect, test } from 'vitest'
import type { AgentJournalItemIdentity } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { decodeTranscriptStream } from '../../transcript-streaming/transcript-stream-lines'
import { createPiTranscriptCollector } from './journal-pi-active-branch'
import { createRustPiHistory } from './rust-pi-history'
import { prepareLegacyTranscriptImport } from './journal-legacy-import'

test('real Pi history projection preserves frozen complete messages and source identities', async () => {
  const fixture: {
    cases: {
      name: string
      lines: string[]
      expected?: { message: NativeChatMessage; identity: { line: string; index: number } }[]
      error?: string
    }[]
  } = JSON.parse(
    await readFile(
      join(process.cwd(), 'native/tavro-rust/crates/tavro-history/tests/fixtures/pi-history.json'),
      'utf8'
    )
  )
  for (const item of fixture.cases) {
    const collector = createPiTranscriptCollector(
      (message, identity) => ({ message, identity }),
      (line, index) => ({
        provider: 'legacy',
        agent: 'pi',
        sessionId: 'fixture',
        recordId: JSON.stringify({ line, index })
      })
    )
    const actual: { message: NativeChatMessage; identity: AgentJournalItemIdentity }[] = []
    const run = async () => {
      for (const [index, line] of item.lines.entries()) {
        collector.record(line, `fixture:${index}`, index)
        await collector.drain()
      }
      await collector.project((value) => actual.push(value))
    }
    try {
      if (item.error) {
        await expect(run(), item.name).rejects.toThrow(item.error)
      } else {
        await run()
        expect(actual, item.name).toEqual(
          item.expected!.map(({ message, identity }) => ({
            message,
            identity: {
              provider: 'legacy',
              agent: 'pi',
              sessionId: 'fixture',
              recordId: JSON.stringify(identity)
            }
          }))
        )
      }
    } finally {
      await collector.close()
    }
  }
})

test('streamed history keeps byte offsets, Unicode and complete order across pages', async () => {
  const history = createRustPiHistory()
  const header = JSON.stringify({ type: 'session', version: 3 })
  const lines = Array.from({ length: 600 }, (_, index) =>
    JSON.stringify({
      id: `行${index}`,
      parentId: index === 0 ? null : `行${index - 1}`,
      text: index === 255 ? '🧭'.repeat(300_000) : `正文${index}`
    })
  )
  const input = Buffer.from([header, ...lines].join('\r\n'))
  async function* chunks() {
    for (let start = 0; start < input.length; start += 8191) {
      yield input.subarray(start, start + 8191)
    }
  }
  let lineIndex = 0
  try {
    const read = await decodeTranscriptStream(
      Readable.from(chunks()),
      'fixture.jsonl',
      7,
      (line, fallbackId) => {
        history.record(line, fallbackId, lineIndex++)
        return null
      },
      true,
      16 * 1024 * 1024,
      false,
      history.drain
    )
    expect(read.consumedBytes).toBe(input.length)
    const selected: { line: string; fallbackId: string; lineIndex: number }[] = []
    await history.project((entry) => selected.push(entry))
    expect(selected.map((entry) => entry.line)).toEqual(lines)
    expect(selected.map((entry) => entry.lineIndex)).toEqual(
      Array.from({ length: 600 }, (_, index) => index + 1)
    )
    expect(selected[0].fallbackId).toBe('fixture.jsonl:0000000000000039')
    expect(Number(selected[599].fallbackId.split(':').at(-1))).toBe(
      7 + input.length - Buffer.byteLength(lines[599])
    )
  } finally {
    await history.close()
  }
})

test('cancelling a live Pi import waits for its real child to exit', async () => {
  const controller = new AbortController()
  let child: ChildProcessByStdio<Writable, Readable, Readable> | undefined
  const history = createRustPiHistory(controller.signal, (options) => {
    child = spawnProcess(options)
    return child
  })
  try {
    history.record('{"type":"session","version":3}', 'header', 0)
    await history.drain()
    expect(child?.pid).toBeGreaterThan(0)
    controller.abort(new Error('stop-import'))
    await history.close()
    expect(child!.exitCode !== null || child!.signalCode !== null).toBe(true)
    await expect(history.project(() => {})).rejects.toThrow('stop-import')
    expect(() => history.record('{}', 'later', 1)).toThrow('stop-import')
  } finally {
    await history.close()
  }
})

test('Rust history keeps physical fallback offsets after invalid UTF-8 and a partial tail', async () => {
  const input = Buffer.from([
    123, 34, 97, 34, 58, 34, 255, 34, 125, 10, 123, 34, 98, 34, 58, 49, 125
  ])
  for (const includeTrailingLine of [true, false]) {
    const history = createRustPiHistory()
    let index = 0
    try {
      const read = await decodeTranscriptStream(
        Readable.from([...input].map((byte) => Buffer.from([byte]))),
        'raw',
        0,
        (line, fallbackId) => {
          history.record(line, fallbackId, index++)
          return null
        },
        includeTrailingLine,
        16 * 1024 * 1024,
        false,
        history.drain
      )
      const entries: { line: string; fallbackId: string; lineIndex: number }[] = []
      await history.project((entry) => entries.push(entry))
      expect(read.consumedBytes).toBe(includeTrailingLine ? 17 : 10)
      expect(entries).toEqual(
        [
          { line: '{"a":"\ufffd"}', fallbackId: 'raw:0000000000000000', lineIndex: 0 },
          { line: '{"b":1}', fallbackId: 'raw:0000000000000010', lineIndex: 1 }
        ].slice(0, includeTrailingLine ? 2 : 1)
      )
    } finally {
      await history.close()
    }
  }
})

test('oversized records and incomplete identities cannot produce successful imports', async () => {
  const history = createRustPiHistory()
  try {
    expect(() => history.record('x'.repeat(16 * 1024 * 1024 + 1), 'id', 0)).toThrow('bounds')
    history.record('{"type":"session","version":3}', 'header', 0)
    history.record('{"id":"leaf"}', 'leaf', 1)
    await expect(history.project(() => {})).rejects.toThrow('no valid branch identity')
  } finally {
    await history.close()
  }
})

test('journal preparation admits only the matching source and imports the selected branch', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-pi-history-'))
  const filePath = join(directory, 'fixture.jsonl')
  const records = [
    { type: 'session', version: 3, id: 'fixture', cwd: directory },
    { type: 'message', id: 'a', parentId: null, message: { role: 'user', content: 'first' } },
    {
      type: 'message',
      id: 'sibling',
      parentId: 'a',
      message: { role: 'user', content: 'excluded' }
    },
    { type: 'message', id: 'leaf', parentId: 'a', message: { role: 'assistant', content: 'last' } }
  ]
  try {
    await writeFile(filePath, records.map((record) => JSON.stringify(record)).join('\n'))
    const source = { providerSessionId: 'fixture', workspaceCwd: directory }
    const result = await prepareLegacyTranscriptImport({
      agent: 'pi',
      sessionId: 'journal',
      options: { filePath, source }
    })
    expect(result.ok && result.items.map((item) => item.body)).toEqual([
      { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'first' }] },
      { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'last' }] }
    ])
    expect(result.ok && result.items.map((item) => item.identity)).toEqual([
      { provider: 'legacy', agent: 'pi', sessionId: 'journal', recordId: 'a' },
      { provider: 'legacy', agent: 'pi', sessionId: 'journal', recordId: 'leaf' }
    ])
    const refused = await prepareLegacyTranscriptImport({
      agent: 'pi',
      sessionId: 'journal',
      options: {
        filePath,
        source: { ...source, providerSessionId: 'other' }
      }
    })
    expect(refused).toMatchObject({
      ok: false,
      error: 'The saved conversation does not match the requested provider identity.'
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
