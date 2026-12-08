import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '../../../..')
const temporary = mkdtempSync(join(tmpdir(), 'tavro-muse-fixture-'))
try {
  const bundle = join(temporary, 'baseline.cjs')
  await build({
    entryPoints: [join(root, 'src/main/muse-usage/muse-usage-record-parser.ts')],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    plugins: [
      {
        name: 'saved-muse-parser',
        setup(builder) {
          builder.onResolve({ filter: /muse-usage-record-parser\.ts$/ }, (input) => ({
            path: input.path
          }))
          builder.onLoad({ filter: /muse-usage-record-parser\.ts$/ }, ({ path }) => ({
            contents: readFileSync(
              join(
                root,
                'docs/reports/assets/2026-12-08-muse-rust-parser/baseline-sources/muse-usage-record-parser.ts.txt'
              ),
              'utf8'
            ),
            loader: 'ts',
            resolveDir: dirname(path)
          }))
        }
      }
    ]
  })
  const { parseMuseUsageLine } = await import(pathToFileURL(bundle).href)
  const initial = { sessionId: 'synthetic-muse', cwd: null, currentModel: null }
  const context = structuredClone(initial)
  const meta = (payload_type, record) => ({ payload_type, payload: { record } })
  const usage = (
    tokens = { input_tokens: 10, output_tokens: 2 },
    recorded_at = 1796601600000123,
    model
  ) => ({
    payload_type: 'runtime.session',
    recorded_at,
    payload: { event: { kind: 'model_completed', usage: tokens, model } }
  })
  const records = [
    '{broken model_completed',
    null,
    [],
    {},
    meta('runtime.session.route_facts', { cwd: ' /fallback ' }),
    meta('runtime.session.metadata', {
      workspace_root: '\ufeff /主项目 \u3000',
      model_id: ' model-a '
    }),
    usage(),
    meta('runtime.session.metadata', { model_id: 'ignored' }),
    usage(),
    meta('run.model.configured', { model_id: 'model-b' }),
    usage(),
    meta('runtime.model_reconfigure.completed', { effective: { model_id: 'model-c' } }),
    usage(
      { input_tokens: 10, cached_tokens: 50, output_tokens: 2, reasoning_tokens: 8 },
      1796601600000123,
      ' override '
    ),
    usage({
      input_tokens: 10,
      cached_tokens: 0,
      cache_read_tokens: 3,
      output_tokens: 2,
      reasoning_tokens: 1
    }),
    usage({ input_tokens: 10, cached_tokens: '4', cache_read_tokens: 2, output_tokens: 2 }),
    usage({ input_tokens: -10, cached_tokens: -3, output_tokens: -2, reasoning_tokens: -1 }),
    usage({ input_tokens: 0, output_tokens: 0 }),
    usage({}, 0),
    usage({}, -1),
    usage({}, '123'),
    usage({ input_tokens: 1 }, 999),
    usage({ input_tokens: 1 }, 253402300800000000),
    usage({ input_tokens: 1 }, 8640000000000000000),
    usage({ input_tokens: 1 }, 8640000000000000000 - 2048),
    usage({ input_tokens: 1 }, 8640000000000000000 + 2048),
    usage({ input_tokens: 1e308, output_tokens: 1e308 }),
    {
      children: [
        { record_json: JSON.stringify(meta('run.model.configured', { model_id: 'wrapped' })) },
        { record_json: JSON.stringify(usage()) },
        { record_json: usage() },
        { record_json: '{bad}' },
        {},
        { record_json: 'null' }
      ]
    },
    { children: [{ record_json: { children: [{ record_json: usage() }] } }] },
    { ...usage(), children: [] },
    { ...usage(), children: 'not-array' },
    { payload_type: 'runtime.session.metadata', payload: { record: null } },
    JSON.stringify(usage()).replace('model_completed', 'model_\\u0063ompleted'),
    JSON.stringify(usage()).replace('1796601600000123', '1e400'),
    JSON.stringify(usage({ input_tokens: 1, output_tokens: 2 })).replace(
      '"input_tokens":1',
      '"input_tokens":1e400'
    ),
    JSON.stringify(usage()).replace('"input_tokens":10', '"input_tokens":999,"input_tokens":10')
  ]
  const steps = records.map((record) => {
    const line = typeof record === 'string' ? record : JSON.stringify(record)
    return { line, events: parseMuseUsageLine(line, context), context: structuredClone(context) }
  })
  const output = join(root, 'native/tavro-rust/crates/tavro-usage/tests/fixtures/muse-records.json')
  writeFileSync(output, `${JSON.stringify({ initial, steps }, null, 2)}\n`)
  process.stdout.write(`Saved ${steps.length} transitions to ${output}\n`)
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
