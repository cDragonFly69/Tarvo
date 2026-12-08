import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '../../../..')
const baseline = join(root, 'docs/reports/assets/2026-12-08-codex-rust-parser/baseline-sources')
const temporary = mkdtempSync(join(tmpdir(), 'tavro-codex-fixture-'))
try {
  const bundle = join(temporary, 'baseline.cjs')
  await build({
    entryPoints: [join(root, 'src/main/codex-usage/codex-usage-record-parser.ts')],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    plugins: [
      {
        name: 'saved-parser',
        setup(builder) {
          builder.onResolve(
            { filter: /codex-usage-(record-parser|token-delta)(\.ts)?$/ },
            (input) => ({
              path: resolve(input.resolveDir || root, `${input.path.replace(/\.ts$/, '')}.ts`)
            })
          )
          builder.onLoad(
            { filter: /codex-usage-(record-parser|token-delta)\.ts$/ },
            ({ path }) => ({
              contents: readFileSync(join(baseline, `${basename(path)}.txt`), 'utf8'),
              loader: 'ts',
              resolveDir: dirname(path)
            })
          )
        }
      }
    ]
  })
  const { parseCodexUsageRecord } = await import(pathToFileURL(bundle).href)
  const context = {
    sessionId: 'file-session',
    sessionCwd: null,
    currentCwd: null,
    currentModel: null,
    previousTotals: null
  }
  const usage = (input, cached = 0, output = 0, reasoning = 0, total) => ({
    input_tokens: input,
    cached_input_tokens: cached,
    output_tokens: output,
    reasoning_output_tokens: reasoning,
    ...(total === undefined ? {} : { total_tokens: total })
  })
  let sequence = 0
  const event = (total, last, extra = {}) => ({
    type: 'event_msg',
    timestamp: `2026-12-07T00:00:${String(sequence++).padStart(2, '0')}Z`,
    payload: {
      type: 'token_count',
      info: { total_token_usage: total, last_token_usage: last },
      ...extra
    }
  })
  const cases = [
    {
      name: 'totals-resets-stale-and-last-only',
      initial: context,
      records: [
        '{broken',
        {},
        {
          type: 'session_meta',
          payload: { id: ' fork-session ', cwd: '\ufeff /workspace/项目 \u3000' }
        },
        { type: 'turn_context', payload: { turn_id: 'turn-a', model_name: 'gpt-test' } },
        event(usage(100, 20, 10, 3), null),
        event(usage(100, 20, 10, 3, 999), usage(4)),
        event(usage(110, 23, 14, 4), usage(10, 3, 4, 1)),
        event(usage(109, 23, 14, 4), usage(2)),
        event(usage(40, 2, 4), usage(10, 3, 4, 1)),
        event(usage(10, 0, 0), null),
        event(usage(16, 1, 4), null),
        event(null, usage(7, 2, 2)),
        event(usage(23, 3, 6), usage(7, 2, 2)),
        event(usage(24, 3, 6), usage(0)),
        event(usage(25, 3, 6), null),
        { type: 'turn_context', payload: { cwd: 'C:\\project', model: ' ' } },
        event(null, usage(272000, 300000, 2)),
        event(null, usage(272001, 200000, 4)),
        event(usage(1000000, 300000, 100), null),
        { type: 'event_msg', timestamp: 'now', payload: { type: 'token_count', info: null } },
        event(null, usage(-2, -1, -3)),
        event(null, { input_tokens: '10', cache_read_input_tokens: 5, output_tokens: 1 }),
        event(null, {
          input_tokens: 6,
          cached_input_tokens: '2',
          cache_read_input_tokens: 5,
          output_tokens: 1
        }),
        event([], []),
        event(null, null),
        { type: 'event_msg', payload: { type: 'token_count', info: {} } }
      ]
    },
    {
      name: 'copied-suffix-total-only-baseline',
      initial: { ...context, totalOnlyBaselinePending: true },
      records: [
        { type: 'event_msg', timestamp: 'now', payload: { type: 'token_count', info: null } },
        event(usage(100), null),
        event(usage(120), null),
        event(null, usage(5)),
        event(usage(130), null)
      ]
    },
    {
      name: 'model-precedence-and-trimming',
      initial: context,
      records: [
        { type: 'turn_context', payload: { model: 'context-model', turn_id: 'id', cwd: '/a' } },
        ...[
          { model: 'direct', model_name: 'other', info: { model: 'nested' } },
          { model_name: 'direct-name', info: { model: 'nested' } },
          {
            info: { model: 'nested', model_name: 'nested-name', metadata: { model: 'nested-meta' } }
          },
          { info: { model_name: 'nested-name', metadata: { model: 'nested-meta' } } },
          { info: { metadata: { model: 'nested-meta' } }, metadata: { model: 'meta' } },
          { metadata: { model: ' \ufeff meta \u2029' } },
          { model: '\u0085not-trimmed\u0085' },
          {}
        ].map((fields) =>
          event(null, null, {
            ...fields,
            info: { ...fields.info, last_token_usage: usage(1, 0, 1) }
          })
        ),
        { type: 'session_meta', payload: {} },
        { type: 'turn_context', payload: {} }
      ]
    },
    {
      name: 'numeric-identity',
      initial: context,
      records: [
        ...[0.000001, 0.0000001, 1e20, 1e21, -0, -1e-7, 0.1, 9007199254740992].map((n) =>
          event(null, usage(n, 0, 1))
        ),
        '{"type":"event_msg","timestamp":"overflow","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":1e400,"output_tokens":1}}}}'
      ]
    },
    {
      name: 'empty-info-consumes-suffix-flag',
      initial: { ...context, totalOnlyBaselinePending: true },
      records: [event(null, null), event(usage(9), null)]
    }
  ]
  const fixture = cases.map(({ name, initial, records }) => {
    const state = structuredClone(initial)
    const steps = records.map((record) => {
      const line = typeof record === 'string' ? record : JSON.stringify(record)
      const expected = parseCodexUsageRecord(line, state)
      return { line, event: expected, context: structuredClone(state) }
    })
    return { name, initial, steps }
  })
  assert.equal(fixture[0].steps[4].event.inputTokens, 100)
  assert.equal(fixture[1].steps[1].event, null)
  const output = join(
    root,
    'native/tavro-rust/crates/tavro-usage/tests/fixtures/codex-records.json'
  )
  writeFileSync(output, `${JSON.stringify(fixture, null, 2)}\n`)
  process.stdout.write(
    `Saved ${fixture.length} scenarios, ${fixture.reduce((sum, test) => sum + test.steps.length, 0)} transitions to ${output}\n`
  )
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
