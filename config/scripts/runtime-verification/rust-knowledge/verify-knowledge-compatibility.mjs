import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'
import { build } from 'esbuild'
import { verifyKnowledgeWriterIds } from './knowledge-id-host-roundtrip.mjs'
import { verifyLegacyPaths } from './verify-legacy-paths.mjs'

// Reuses the 2026-12-07 knowledge comparison against the pre-cutover production store.
const baselineRef = '972794430564d141f0a714001d9f06db35613d0b'
const baselineModules = {
  store:
    '972794430564d141f0a714001d9f06db35613d0b:src/main/tavro-tools/knowledge/knowledge-store.ts',
  card: '972794430564d141f0a714001d9f06db35613d0b:src/main/tavro-tools/knowledge/knowledge-card.ts',
  importer:
    '972794430564d141f0a714001d9f06db35613d0b:src/main/tavro-tools/knowledge/legacy-knowledge-import.ts',
  contract: '972794430564d141f0a714001d9f06db35613d0b:src/shared/tavro-tools/knowledge-contract.ts',
  sqlite: '972794430564d141f0a714001d9f06db35613d0b:src/main/sqlite/sync-database.ts'
}
const root = resolve(import.meta.dirname, '../../../..')
const executable = resolve(
  process.argv[2] ??
    join(
      'native/tavro-rust/target/debug',
      process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
    )
)
const evidence = resolve(
  process.argv[3] ?? 'docs/reports/assets/2026-12-08-knowledge-snapshot-compatibility'
)
const require = createRequire(import.meta.url)
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tavro-knowledge-compatibility-')))
const writerIdsOnly = process.argv[4] === '--writer-ids-only'
const checks = []
const sourceHashes = {}
let database
let runtime
let failure

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function verifyCompatibility() {
  const baselineFiles = new Set(
    execFileSync('git', ['ls-tree', '-r', '--name-only', baselineRef, '--', 'src', 'packages'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024
    })
      .trim()
      .split('\n')
  )
  const baselineBundle = join(directory, 'baseline.cjs')
  await build({
    stdin: {
      contents:
        "export * from 'legacy-knowledge:store'; export * from 'legacy-knowledge:card'; export { importLegacyKnowledge } from 'legacy-knowledge:importer'; export { knowledgeSearchInput, knowledgeSaveInput } from 'legacy-knowledge:contract'; export { default as SyncDatabase } from 'legacy-knowledge:sqlite'",
      resolveDir: root,
      loader: 'ts'
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: baselineBundle,
    nodePaths: [join(root, 'node_modules')],
    plugins: [
      {
        name: 'fixed-git-knowledge-sources',
        setup(plugin) {
          plugin.onResolve({ filter: /^legacy-knowledge:/ }, (args) => {
            const object = baselineModules[args.path.slice('legacy-knowledge:'.length)]
            assert.ok(object?.startsWith(`${baselineRef}:`), `unknown baseline module ${args.path}`)
            return { path: object, namespace: 'legacy-knowledge' }
          })
          plugin.onResolve({ filter: /^\./, namespace: 'legacy-knowledge' }, (args) => {
            const importer = args.importer.slice(baselineRef.length + 1)
            const base = posix.normalize(posix.join(posix.dirname(importer), args.path))
            const file = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}/index.ts`].find(
              (candidate) => baselineFiles.has(candidate)
            )
            assert.ok(file, `missing historical import ${args.path} from ${args.importer}`)
            return { path: `${baselineRef}:${file}`, namespace: 'legacy-knowledge' }
          })
          plugin.onLoad({ filter: /.*/, namespace: 'legacy-knowledge' }, async (args) => {
            const file = args.path.slice(baselineRef.length + 1)
            const contents = execFileSync('git', ['show', args.path], {
              cwd: root,
              maxBuffer: 8 * 1024 * 1024
            })
            sourceHashes[file] = digest(contents)
            const saved = join(evidence, 'baseline-sources', `${file}.txt`)
            await mkdir(dirname(saved), { recursive: true })
            await writeFile(saved, contents)
            const loader = file.endsWith('.json') ? 'json' : file.endsWith('.tsx') ? 'tsx' : 'ts'
            return { contents, loader, resolveDir: root }
          })
        }
      }
    ]
  })
  assert.ok(sourceHashes[baselineModules.store.slice(baselineRef.length + 1)])
  const currentBundle = join(directory, 'runtime.cjs')
  await build({
    entryPoints: [join(root, 'src/main/tavro-tools/knowledge/rust-knowledge-runtime.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: currentBundle
  })
  const {
    KnowledgeStore,
    SyncDatabase,
    parseKnowledgeCard,
    renderKnowledgeCard,
    importLegacyKnowledge,
    knowledgeSearchInput,
    knowledgeSaveInput
  } = require(baselineBundle)
  const { RustKnowledgeRuntime } = require(currentBundle)
  const verifyInput = {
    directory,
    executable,
    RustKnowledgeRuntime,
    KnowledgeStore,
    SyncDatabase,
    parseKnowledgeCard,
    renderKnowledgeCard,
    checks
  }
  await verifyKnowledgeWriterIds(verifyInput)
  if (writerIdsOnly) {
    return
  }
  await verifyLegacyPaths({ ...verifyInput, evidence, importLegacyKnowledge })
  const path = join(directory, 'knowledge.sqlite')
  database = new SyncDatabase(path)
  database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA trusted_schema = OFF')
  const original = new KnowledgeStore(database)
  // Production IPC validates these inputs before calling the store.
  const originalSearch = (input) => original.search(knowledgeSearchInput.parse(input))
  const originalSave = (input) => original.save(knowledgeSaveInput.parse(input))
  for (let index = 0; index < 65; index++) {
    originalSave({
      id: `card-${String(index).padStart(3, '0')}`,
      expectedRevision: 0,
      title: ['项目知识', 'Alpha project', 'Résumé'][index % 3],
      body: index === 64 ? `${'a'.repeat(159)}😀 tail` : `正文 ${index}，知识查询 body project.`
    })
  }
  runtime = new RustKnowledgeRuntime({ executable, database: path })
  for (const query of [
    '',
    '知识',
    'project',
    'résumé',
    'body project',
    'not-present',
    '　知识　'
  ]) {
    for (const type of [undefined, 'note', 'project']) {
      const input = { query, ...(type ? { type } : {}) }
      assert.deepEqual(
        await runtime.search(input),
        originalSearch(input),
        `search ${JSON.stringify(input)}`
      )
      checks.push({ operation: 'search', query, type: type ?? null })
    }
  }
  for (const id of ['card-000', 'card-032', 'card-064']) {
    const expected = original.read(id)
    assert.deepEqual(await runtime.read(id), expected)
    for (const entry of expected.sources) {
      assert.equal(await runtime.source(id, entry.id), original.source(id, entry.id))
    }
    for (const entry of expected.history) {
      assert.deepEqual(await runtime.revision(id, entry.id), original.revision(id, entry.id))
    }
    checks.push({ operation: 'read-source-history', id })
  }
  const updated = await runtime.save({
    id: 'card-032',
    expectedRevision: 1,
    title: 'Rust 修改',
    body: '由 Rust 写入，由原实现读取。'
  })
  assert.deepEqual(original.read('card-032'), updated)
  checks.push({ operation: 'Rust write read by original TypeScript store' })
  const originalUpdate = originalSave({
    id: 'card-032',
    expectedRevision: 2,
    title: '原实现修改',
    body: '由 TypeScript 写入，由 Rust 重新读取。'
  })
  assert.deepEqual(await runtime.read('card-032'), originalUpdate)
  assert.deepEqual(
    await runtime.search({ query: '重新读取' }),
    originalSearch({ query: '重新读取' })
  )
  checks.push({ operation: 'TypeScript write read by Rust with cache invalidation' })

  const unicodeInput = {
    id: 'unicode-save',
    expectedRevision: 0,
    title: '😀'.repeat(1000),
    body: 'Unicode 标题边界'
  }
  const unicodeSaved = await runtime.save(unicodeInput)
  assert.deepEqual(original.read(unicodeInput.id), unicodeSaved)
  const unicodeOriginal = originalSave({ ...unicodeInput, expectedRevision: 1, body: '旧实现写入' })
  assert.deepEqual(await runtime.read(unicodeInput.id), unicodeOriginal)
  checks.push({ operation: 'Unicode 1000-code-point save bidirectional compatibility' })
  const tooLong = { ...unicodeInput, expectedRevision: 2, title: '😀'.repeat(1001) }
  assert.throws(() => originalSave(tooLong))
  await assert.rejects(runtime.save(tooLong))
  assert.deepEqual(await runtime.read(unicodeInput.id), unicodeOriginal)
  checks.push({ operation: 'Unicode overlong save rejected without persistence changes' })
  const limitQuery = { query: '😀'.repeat(8000) }
  assert.deepEqual(await runtime.search(limitQuery), originalSearch(limitQuery))
  checks.push({ operation: 'Unicode 8000-code-point search compatibility' })
  const overlongQuery = { query: '😀'.repeat(8001) }
  assert.throws(() => originalSearch(overlongQuery))
  await assert.rejects(runtime.search(overlongQuery))
  checks.push({ operation: 'Unicode overlong search rejected' })

  // Lone UTF-16 surrogates in RPC inputs must be rejected cleanly without terminating the runtime.
  for (const { label, run } of [
    { label: 'search-lone-high', run: () => runtime.search({ query: '\uD800' }) },
    { label: 'search-lone-low', run: () => runtime.search({ query: 'a\uDFFFb' }) },
    {
      label: 'save-lone-title',
      run: () =>
        runtime.save({
          id: 'lone-surrogate-card',
          expectedRevision: 0,
          title: 'bad\uD800title',
          body: 'ok'
        })
    },
    {
      label: 'save-lone-body',
      run: () =>
        runtime.save({
          id: 'lone-surrogate-card',
          expectedRevision: 0,
          title: 'ok',
          body: 'bad\uDC00body'
        })
    },
    { label: 'read-lone-id', run: () => runtime.read('card-\uD800') },
    {
      label: 'import-lone-path',
      run: () => runtime.importLegacy('/tmp/\uD800/workspace.sqlite')
    }
  ]) {
    await assert.rejects(run, /孤立 UTF-16 代理项/, `RPC lone surrogate ${label}`)
    assert.equal(runtime.isAlive(), true, `runtime remains alive after ${label}`)
    checks.push({ operation: 'RPC lone UTF-16 surrogate rejected without crash', label })
  }
  assert.deepEqual(await runtime.read('card-000'), original.read('card-000'))
  checks.push({ operation: 'runtime healthy after lone UTF-16 rejections' })

  const card = original.record('card-000').card
  const markdown = renderKnowledgeCard({ ...card, id: 'yaml-card', sources: [] })
  const cases = [
    ['ordinary', markdown],
    ['BOM-CRLF', `\uFEFF${markdown.replaceAll('\n', '\r\n')}`],
    ['block-title', markdown.replace(/title: .*\n/, 'title: |-\n  中文 😀\n  second line\n')],
    ['explicit-string', markdown.replace(/title: .*\n/, 'title: !!str 123\n')],
    ['local-tag-string', markdown.replace(/title: .*\n/, 'title: !custom hello\n')],
    ['local-tag-number', markdown.replace(/title: .*\n/, 'title: !custom 123\n')],
    ['local-tag-sequence', markdown.replace('tags: []', 'tags: !custom [one, two]')],
    ['local-tag-root', markdown.replace('---\n', '---\n!custom\n')],
    ['uri-tag', markdown.replace(/title: .*\n/, 'title: !<tag:example.test,2026:title> hello\n')],
    ['nonspecific-tag', markdown.replace(/title: .*\n/, 'title: ! 123\n')],
    ['tagged-extension', markdown.replace('\n---\n', '\nvendor: !custom {value: 12}\n---\n')],
    ['decimal-leading-zero', markdown.replace('revision: 1', 'revision: 01')],
    ['exponent-revision', markdown.replace('revision: 1', 'revision: 1e0')],
    ['octal-revision', markdown.replace('revision: 1', 'revision: 0o1')],
    ['hex-revision', markdown.replace('revision: 1', 'revision: 0x1')],
    ['unicode-combining', markdown.replace(/title: .*\n/, 'title: "é Ελληνικά 中文 😀"\n')],
    ['unicode-title-500', markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(500)}"\n`)],
    ['unicode-title-501', markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(501)}"\n`)],
    ['unicode-title-limit', markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(1000)}"\n`)],
    [
      'unicode-title-over-limit',
      markdown.replace(/title: .*\n/, `title: "${'😀'.repeat(1001)}"\n`)
    ],
    ['unicode-before-tag', markdown.replace('tags: []', 'tags: !custom ["中文", "😀"]')],
    [
      'nested-tags',
      markdown.replace('\n---\n', '\nvendor: !custom {value: !inner 012, text: ! 123}\n---\n')
    ],
    ['signed-leading-zero', markdown.replace('revision: 1', 'revision: +001')],
    ['tagged-leading-zero', markdown.replace('revision: 1', 'revision: !!int 001')],
    ['quoted-leading-zero', markdown.replace('revision: 1', "revision: !!int '001'")],
    ['escaped-leading-zero', markdown.replace('revision: 1', 'revision: !!int "\\x30\\x30\\x31"')],
    ['string-leading-zero', markdown.replace(/title: .*\n/, 'title: !!str 001\n')],
    ...['+0x1', '0b1', '0_1', '1.0', '01e0', '1_000', '!!float 1', '!!int 1.0'].map((value) => [
      `revision-${value}`,
      markdown.replace('revision: 1', `revision: ${value}`)
    ]),
    ...['.6', '+.6', '00.6', '6e-1', '.inf', '-.Inf', '!!str 0.6'].map((value) => [
      `importance-${value}`,
      markdown.replace('importance: 0.6', `importance: ${value}`)
    ]),
    ...['YES', 'on', 'true', '2026-12-08', '!!str true'].map((value) => [
      `title-${value}`,
      markdown.replace(/title: .*\n/, `title: ${value}\n`)
    ]),
    [
      'memory-nested-numbers',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {count: 001, exponent: 1e21, nested: [true, null, "中文"]}\n---\n'
      )
    ],
    ['duplicate-tagged-key', markdown.replace('type: note', 'type: note\n!custom type: project')],
    ['unicode-escape', markdown.replace(/title: .*\n/, 'title: "\\u4E2D\\U0001F600"\n')],
    ['unknown-field', markdown.replace('\n---\n', '\nvendor:\n  nested: [one, two]\n---\n')],
    ['duplicate-key', markdown.replace('type: note', 'type: note\ntype: project')],
    [
      'alias',
      markdown.replace('sources: []', 'sources: &source []').replace('links: []', 'links: *source')
    ],
    ['null-title', markdown.replace(/title: .*\n/, 'title: null\n')],
    ['nonfinite-importance', markdown.replace('importance: 0.6', 'importance: .nan')],
    // Expanded 3.2 YAML tags, anchors, merge keys, multi-doc, and block/folded scalars
    ['tag-str-uri', markdown.replace(/title: .*\n/, 'title: !<tag:yaml.org,2002:str> 123\n')],
    ['tag-int-uri', markdown.replace('revision: 1', 'revision: !<tag:yaml.org,2002:int> 001')],
    [
      'tag-float-uri',
      markdown.replace('importance: 0.6', 'importance: !<tag:yaml.org,2002:float> 0.6')
    ],
    [
      'tag-bool-in-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {ok: !!bool true, q: !!bool "true", no: !!bool FALSE, bad: !!bool yes}\n---\n'
      )
    ],
    [
      'tag-null-in-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {a: !!null ~, b: !!null "", c: !!null null, d: !!null bad}\n---\n'
      )
    ],
    ['tag-seq-explicit', markdown.replace('tags: []', 'tags: !!seq [a, b]')],
    ['tag-map-explicit', markdown.replace('\n---\n', '\npersonalMemory: !!map {k: 1}\n---\n')],
    [
      'tag-timestamp-createdAt',
      markdown.replace(/createdAt: .*\n/, 'createdAt: !!timestamp 2026-12-08T00:00:00Z\n')
    ],
    [
      'tag-timestamp-title',
      markdown.replace(/title: .*\n/, 'title: !!timestamp 2026-12-08T00:00:00Z\n')
    ],
    ['tag-binary-title', markdown.replace(/title: .*\n/, 'title: !!binary SGVsbG8=\n')],
    ['tag-set-memory', markdown.replace('\n---\n', '\npersonalMemory: !!set {a: null}\n---\n')],
    ['tag-omap-memory', markdown.replace('\n---\n', '\npersonalMemory: !!omap [{a: 1}]\n---\n')],
    ['tag-str-on-seq', markdown.replace('tags: []', 'tags: !!str [a, b]')],
    ['tag-map-on-scalar', markdown.replace(/title: .*\n/, 'title: !!map 123\n')],
    ['tag-seq-on-scalar', markdown.replace(/title: .*\n/, 'title: !!seq 123\n')],
    [
      'tag-directive-custom',
      markdown
        .replace('---\n', '---\n%TAG !e! tag:example.com,2026:\n---\n')
        .replace(/title: .*\n/, 'title: !e!foo 123\n')
    ],
    ['tag-unknown-double-bang', markdown.replace(/title: .*\n/, 'title: !!unknown 123\n')],
    ['anchor-no-alias-scalar', markdown.replace(/title: .*\n/, 'title: &t "anchored"\n')],
    ['anchor-with-tag-before', markdown.replace(/title: .*\n/, 'title: !custom &t 123\n')],
    ['anchor-with-tag-after', markdown.replace(/title: .*\n/, 'title: &t !custom 123\n')],
    ['anchor-with-int-tag', markdown.replace('revision: 1', 'revision: !!int &r 001')],
    ['merge-key-literal', markdown.replace('\n---\n', '\n<<: {title: "merged"}\n---\n')],
    [
      'merge-key-in-memory',
      markdown.replace('\n---\n', '\npersonalMemory: {a: 1, <<: {b: 2}}\n---\n')
    ],
    ['doc-end-marker', markdown.replace('\n---\n', '\n...\n---\n')],
    ['multi-doc-in-header', markdown.replace('\n---\n', '\n...\nid: second\n---\n')],
    ['block-literal-keep', markdown.replace(/title: .*\n/, 'title: |+\n  line1\n\n')],
    [
      'block-folded-indent',
      markdown.replace(/title: .*\n/, 'title: >2-\n    indented\n  normal\n')
    ],
    ['block-literal-int-tag', markdown.replace('revision: 1', 'revision: !!int |-\n  001')],
    ['block-folded-int-tag', markdown.replace('revision: 1', 'revision: !!int >-\n  001')],
    [
      'block-literal-float-tag',
      markdown.replace('importance: 0.6', 'importance: !!float |-\n  0.6')
    ],
    // Expanded 3.2 special numbers
    ['num-neg-zero-importance', markdown.replace('importance: 0.6', 'importance: -0')],
    ['num-neg-zero-float-importance', markdown.replace('importance: 0.6', 'importance: -0.0')],
    ['num-neg-zero-revision', markdown.replace('revision: 1', 'revision: -0')],
    [
      'num-neg-zero-memory',
      markdown.replace('\n---\n', '\npersonalMemory: {z: -0, zf: -0.0, ze: -0e0}\n---\n')
    ],
    ['num-max-safe-rev', markdown.replace('revision: 1', 'revision: 9007199254740991')],
    ['num-unsafe-rev', markdown.replace('revision: 1', 'revision: 9007199254740992')],
    ['num-huge-rev-u64', markdown.replace('revision: 1', 'revision: 18446744073709551616')],
    [
      'num-huge-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {big: 9007199254740993, huge: 999999999999999999999999999999}\n---\n'
      )
    ],
    ['num-overflow-memory', markdown.replace('\n---\n', '\npersonalMemory: {over: 1e309}\n---\n')],
    [
      'num-nan-memory',
      markdown.replace('\n---\n', '\npersonalMemory: {n: .nan, p: .inf, m: -.inf}\n---\n')
    ],
    [
      'num-octal-hex-memory',
      markdown.replace(
        '\n---\n',
        '\npersonalMemory: {o: 0o77, h: 0x1a, badO: -0o7, badH: -0x1, upperH: 0X10, lz: 007, zero: 00}\n---\n'
      )
    ],
    ['num-sci-importance-small', markdown.replace('importance: 0.6', 'importance: 1e-7')],
    ['num-sci-importance-mid', markdown.replace('importance: 0.6', 'importance: 1e-6')],
    ['num-sci-importance-zero', markdown.replace('importance: 0.6', 'importance: 0e0')],
    [
      'num-quoted-vs-plain',
      markdown
        .replace(/title: .*\n/, 'title: "001"\n')
        .replace('tags: []', 'tags: [".nan", ".inf", "-0", "0x10", "true", "null"]')
    ],
    ['num-quoted-revision', markdown.replace('revision: 1', 'revision: "1"')],
    ['num-quoted-importance', markdown.replace('importance: 0.6', 'importance: "0.5"')],
    // Expanded 3.2 Unicode boundaries
    ['unicode-double-bom', `\uFEFF\uFEFF${markdown}`],
    ['unicode-bare-cr-body', markdown.replace(/\n$/, '\rline2\n')],
    ['unicode-nfc-nfd-title', markdown.replace(/title: .*\n/, 'title: "café vs cafe\u0301"\n')],
    ['unicode-non-ascii-key', markdown.replace('\n---\n', '\n中文扩展: 123\ncafé: "值"\n---\n')]
  ]
  // Cases where Rust enforces an explicit safe rejection boundary rather than non-JSON / lone-surrogate coercion
  const explicitRejectCases = [
    [
      'tag-timestamp-memory-rejected',
      markdown.replace('\n---\n', '\npersonalMemory: {ts: !!timestamp 2026-12-08T00:00:00Z}\n---\n')
    ],
    [
      'tag-binary-memory-rejected',
      markdown.replace('\n---\n', '\npersonalMemory: {bin: !!binary SGVsbG8=}\n---\n')
    ],
    ['unicode-lone-surrogate-yaml-rejected', markdown.replace(/title: .*\n/, 'title: "\\ud800"\n')]
  ]
  const fixtures = []
  for (const [name, text] of cases) {
    database.prepare('DELETE FROM knowledge_revisions WHERE card_id = ?').run('yaml-card')
    let expected
    let baselineError
    try {
      expected = parseKnowledgeCard(text)
    } catch (error) {
      baselineError = error.message
    }
    const rev = expected?.revision ?? 1
    database
      .prepare('INSERT OR REPLACE INTO knowledge_cards VALUES (?, ?, ?, ?, ?)')
      .run('yaml-card', rev, card.updatedAt, text, digest(text))
    let mismatch
    let roundTrip
    try {
      if (expected) {
        assert.deepEqual(await runtime.read('yaml-card'), original.read('yaml-card'), name)
        if (rev < Number.MAX_SAFE_INTEGER) {
          const edited = await runtime.save({
            id: 'yaml-card',
            expectedRevision: rev,
            title: 'YAML compatibility edit',
            body: '验证保留字段'
          })
          roundTrip = original.record('yaml-card').card
          // Normalize -0 / NaN / Infinity the same way JSON.stringify does in both TS and Rust renderers.
          const jsonNormalizedExpected = JSON.parse(
            JSON.stringify({
              ...expected,
              title: edited.title,
              body: edited.body,
              revision: rev + 1,
              updatedAt: edited.updatedAt
            })
          )
          assert.deepEqual(
            roundTrip,
            jsonNormalizedExpected,
            `${name}: preserved fields after Rust write`
          )
          assert.deepEqual(original.read('yaml-card'), edited)
          const revision = edited.history.find((entry) => entry.revision === rev + 1)
          assert.equal((await runtime.revision('yaml-card', revision.id)).before, text)
          const oldEdited = originalSave({
            id: 'yaml-card',
            expectedRevision: rev + 1,
            title: 'TypeScript compatibility edit',
            body: '旧实现继续写入'
          })
          assert.deepEqual(await runtime.read('yaml-card'), oldEdited)
        }
      } else {
        await assert.rejects(runtime.read('yaml-card'), undefined, name)
      }
    } catch (error) {
      mismatch = error.message
    }
    fixtures.push({
      name,
      markdown: text,
      accepted: Boolean(expected),
      card: expected ?? null,
      roundTrip: roundTrip ?? null,
      baselineError: baselineError ?? null,
      mismatch: mismatch ?? null
    })
    checks.push({
      operation: 'YAML persisted-card compatibility',
      name,
      accepted: Boolean(expected)
    })
  }
  for (const [name, text] of explicitRejectCases) {
    database.prepare('DELETE FROM knowledge_revisions WHERE card_id = ?').run('yaml-card')
    database
      .prepare('INSERT OR REPLACE INTO knowledge_cards VALUES (?, ?, ?, ?, ?)')
      .run('yaml-card', 1, card.updatedAt, text, digest(text))
    let rustError = null
    try {
      await runtime.read('yaml-card')
    } catch (error) {
      rustError = error.message
    }
    assert.ok(rustError, `${name}: Rust must explicitly reject`)
    assert.equal(runtime.isAlive(), true, `${name}: runtime stays alive after rejection`)
    fixtures.push({
      name,
      markdown: text,
      accepted: false,
      explicitSafeReject: true,
      card: null,
      roundTrip: null,
      baselineError: null,
      rustError,
      mismatch: null
    })
    checks.push({
      operation: 'YAML explicit safe rejection boundary',
      name,
      accepted: false
    })
  }
  await mkdir(evidence, { recursive: true })
  await writeFile(join(evidence, 'yaml-baseline.json'), `${JSON.stringify(fixtures, null, 2)}\n`)
  assert.deepEqual(
    fixtures
      .filter((fixture) => fixture.mismatch)
      .map((fixture) => ({ name: fixture.name, mismatch: fixture.mismatch })),
    []
  )
}

try {
  await verifyCompatibility()
} catch (error) {
  failure = error.stack ?? String(error)
} finally {
  try {
    await runtime?.close()
  } catch (error) {
    failure = `${failure ?? ''}\nRuntime cleanup: ${String(error)}`
  }
  try {
    database?.close()
  } catch (error) {
    failure = `${failure ?? ''}\nDatabase cleanup: ${String(error)}`
  }
  await rm(directory, { recursive: true, force: true })
}
await mkdir(evidence, { recursive: true })
await writeFile(
  join(evidence, 'knowledge-equivalence.json'),
  `${JSON.stringify(
    {
      passed: !failure,
      suite: writerIdsOnly ? 'writer-ids-only' : 'full',
      baselineRef,
      sourceHashes,
      runtimeSha256: digest(await readFile(executable)),
      checks,
      failure: failure ?? null,
      syntheticDataOnly: true,
      node: process.version,
      dependencies: Object.fromEntries(
        ['yaml', 'zod', 'esbuild'].map((name) => [name, require(`${name}/package.json`).version])
      )
    },
    null,
    2
  )}\n`
)
if (failure) {
  throw new Error(failure)
}
console.log(JSON.stringify({ passed: true, cases: checks.length }))
