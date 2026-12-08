import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { bundleClaude, root } from './claude-record-bundle.mjs'

// Explicit fixture regeneration only; tests never rewrite their expected output.
const timestamp = '2026-12-07T00:00:00.000Z'
function row(fields = {}, usage = {}, message = {}) {
  return JSON.stringify({
    type: 'assistant',
    sessionId: 'session',
    timestamp,
    ...fields,
    message: { model: 'claude-sonnet-4-6', usage: { input_tokens: 10, ...usage }, ...message }
  })
}
const cases = [
  {
    name: 'streamed-maxima-first-metadata',
    lines: [
      row(
        { requestId: ' r ', cwd: ' first ', gitBranch: ' main ' },
        { cache_creation_input_tokens: 12, cache_creation: { ephemeral_1h_input_tokens: 30 } },
        { id: ' m ' }
      ),
      row(
        {
          sessionId: 'fork',
          requestId: 'r',
          cwd: 'last',
          gitBranch: 'other',
          timestamp: '2026-12-08T00:00:00Z'
        },
        {
          input_tokens: 7,
          output_tokens: 9,
          cache_read_input_tokens: 8,
          cache_creation_input_tokens: 15,
          cache_creation: { ephemeral_1h_input_tokens: 4 }
        },
        { id: 'm', model: 'other' }
      )
    ]
  },
  {
    name: 'message-uuid-and-anonymous-identities',
    lines: [
      row({ uuid: 'ignored' }, {}, { id: ' id ' }),
      row({ sessionId: 'fork' }, { input_tokens: 20 }, { id: 'id' }),
      row({ uuid: '\ufeffu\u00a0' }),
      row({ uuid: 'u', sessionId: 'fork' }, { output_tokens: 2 }),
      row(),
      row()
    ]
  },
  {
    name: 'request-pairs-and-order',
    lines: [
      row({ requestId: 'a' }, {}, { id: 'm' }),
      row({ requestId: 'b' }, {}, { id: 'm' }),
      row({ requestId: 'a' }, { input_tokens: 90 }, { id: 'm' }),
      row({ uuid: 'fallback' }, {}, { id: '  ' })
    ]
  },
  {
    name: 'missing-null-empty-and-unknown-metadata',
    lines: [
      row({ sessionId: null, cwd: '', gitBranch: '' }, {}, { model: null }),
      row({ sessionId: '' }),
      row({ timestamp: null }),
      row({ timestamp: '' }),
      row({ timestamp: 'invalid-date' }, {}, { model: 'unknown-model' }),
      row({ sessionId: undefined })
    ]
  },
  {
    name: 'null-and-negative-fractional-tokens',
    lines: [
      row(
        {},
        {
          input_tokens: null,
          output_tokens: 2.5,
          cache_read_input_tokens: -1,
          cache_creation_input_tokens: -0.5
        }
      ),
      row({}, { input_tokens: -10 }),
      row({}, { input_tokens: 0 }),
      row(
        {},
        {
          input_tokens: 0,
          cache_creation_input_tokens: 20,
          cache_creation: { ephemeral_1h_input_tokens: null }
        }
      )
    ]
  },
  {
    name: 'ignored-malformed-and-escaped-markers',
    lines: [
      '',
      '{"type":"assistant",',
      JSON.stringify({ type: 'user', content: 'assistant' }),
      row().replace('assistant', '\\u0061ssistant'),
      row({ content: 'assistant' }).replace('assistant', '\\u0061ssistant')
    ]
  },
  {
    name: 'duplicate-json-fields-last-wins',
    lines: [
      row({ requestId: 'r' }, {}, { id: 'm' }).replace(
        '"input_tokens":10',
        '"input_tokens":4,"input_tokens":23'
      ),
      row().replace('"sessionId":"session"', '"sessionId":"discard","sessionId":"kept"')
    ]
  },
  {
    name: 'partial-valid-tail',
    partialTail: true,
    lines: [row({}, {}, { id: 'same' }), row({}, { output_tokens: 50 }, { id: 'same' })]
  },
  {
    name: 'duplicate-nested-objects-replace-subtree',
    lines: [
      `{"type":"assistant","timestamp":"${timestamp}","message":{"id":"discard","model":"discard","usage":{"input_tokens":100}},"message":{"usage":{"output_tokens":5}}}`,
      `{"type":"assistant","timestamp":"${timestamp}","message":false,"message":{"usage":{"input_tokens":4}}}`,
      `{"type":"assistant","timestamp":"${timestamp}","message":{"usage":{"cache_creation_input_tokens":50},"usage":{"input_tokens":3}}}`,
      row({ '\\escaped': 'ignored' }, { input_tokens: 7 }).replace(
        '"input_tokens"',
        '"\\u0069nput_tokens"'
      )
    ]
  },
  { name: 'partial-malformed-tail', partialTail: true, lines: [row(), '{"type":"assistant"'] },
  { name: 'partial-zero-tail', partialTail: true, lines: [row(), row({}, { input_tokens: 0 })] }
]
const directory = await mkdtemp(join(tmpdir(), 'tavro-claude-capture-'))
try {
  const bundle = join(directory, 'baseline.cjs')
  const sourceHashes = await bundleClaude(bundle, true)
  const { readClaudeUsageScanFile } = await import(pathToFileURL(bundle).href)
  for (const fixture of cases) {
    fixture.partialTail ??= false
    const path = join(directory, 'fallback.jsonl')
    await writeFile(path, fixture.lines.join('\n') + (fixture.partialTail ? '' : '\n'))
    const read = await readClaudeUsageScanFile(path)
    fixture.fallbackSessionId = 'fallback'
    fixture.checkpointAvailable = read.checkpoint !== null
    await writeFile(path, fixture.lines.at(-1))
    const tail = await readClaudeUsageScanFile(path)
    fixture.expected = {
      turns: read.turns,
      partialTailProducedTurn: fixture.partialTail && tail.turns.length > 0
    }
    assert.equal(read.processedFile.lineCount, fixture.lines.length)
  }
  const path = join(root, 'native/tavro-rust/crates/tavro-usage/tests/fixtures/claude-records.json')
  await writeFile(path, `${JSON.stringify({ sourceHashes, cases }, null, 2)}\n`)
  process.stdout.write(`Saved ${cases.length} fixed baseline cases to ${path}\n`)
} finally {
  await rm(directory, { recursive: true, force: true })
}
