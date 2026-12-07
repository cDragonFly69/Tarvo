import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '../../../../..')
const source = 'src/shared/native-chat/transcript/messages/structured-agent-question-projection.ts'
const sha = (text) => createHash('sha256').update(text).digest('hex')
const wire = (value) => JSON.stringify({ messages: value.messages, receipts: [...value.receipts] })
const item = (index, revision = 0) => ({
  itemId: `row-${index}`,
  revision,
  sequence: index + 1,
  observedAt: index,
  body:
    index % 2 === 0
      ? { kind: 'message', role: 'user', blocks: [{ type: 'text', text: `Question ${index}` }] }
      : {
          kind: 'tool-call',
          name: 'Bash',
          input: { command: 'synthetic' },
          state: 'running',
          output: {
            head: `Output ${revision}`,
            byteLength: 16,
            digest: 'synthetic',
            truncated: true
          }
        }
})
const question = (index) => ({
  ...item(index),
  body: {
    kind: 'question',
    question: 'Continue?',
    options: [],
    resolution: { state: 'resolved', selectedOptionId: 'yes', resolvedBy: 'fixture', resolvedAt: 1 }
  }
})
const pause = () => new Promise((resolve) => setImmediate(resolve))

if (process.argv[2] === '--sample') {
  const lib = await import(pathToFileURL(process.argv[3]).href)
  const count = 8192
  const updates = 200
  const run = (observe = false) => {
    const projector = lib.createStructuredQuestionProjection()
    const stream = projector.stream()
    let reads = 0
    const observeRows = (rows) =>
      observe
        ? new Proxy(rows, {
            get(target, key, receiver) {
              if (typeof key === 'string' && /^\d+$/.test(key)) {
                reads++
              }
              return Reflect.get(target, key, receiver)
            }
          })
        : rows
    let rows = observeRows(Array.from({ length: count }, (_, index) => item(index)))
    rows[1] = question(1)
    const initial = stream(rows)
    const oldRows = []
    const oldItems = []
    let totalReads = 0
    let totalMs = 0
    let projected
    for (let revision = 1; revision <= updates; revision++) {
      const next = rows.slice()
      next[count - 1] = item(count - 1, revision)
      const revised = observeRows(next)
      lib.noteRevisedInPlace(revised, rows, [count - 1])
      oldRows.push(new WeakRef(rows))
      oldItems.push(new WeakRef(rows[count - 1]))
      reads = 0
      const start = performance.now()
      projected = stream(revised)
      totalMs += performance.now() - start
      totalReads += reads
      assert.equal(projected.receipts, initial.receipts)
      rows = revised
    }
    assert.equal(wire(projected), wire(projector.transcript(rows)))
    // Appends, question revisions, and truncation must preserve the full projection's semantics.
    let changed = [...rows, question(count)]
    assert.equal(wire(stream(changed)), wire(projector.transcript(changed)))
    const revisedQuestion = changed.slice()
    revisedQuestion[1] = {
      ...question(1),
      revision: 2,
      body: {
        ...question(1).body,
        resolution: { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null }
      }
    }
    lib.noteRevisedInPlace(revisedQuestion, changed, [1])
    assert.equal(wire(stream(revisedQuestion)), wire(projector.transcript(revisedQuestion)))
    changed = revisedQuestion.slice(-32)
    assert.equal(wire(stream(changed)), wire(projector.transcript(changed)))
    return {
      count,
      updates,
      totalMs,
      readsPerRevision: totalReads / updates,
      outputSha256: sha(wire(projected)),
      oldRows,
      oldItems,
      stream
    }
  }
  const measured = run()
  const observed = run(true)
  for (let index = 0; index < 4; index++) {
    await pause()
    global.gc()
  }
  const collected = (refs) => refs.filter((ref) => ref.deref() === undefined).length
  console.log(
    JSON.stringify({
      count,
      updates,
      totalMs: measured.totalMs,
      meanMs: measured.totalMs / updates,
      readsPerRevision: observed.readsPerRevision,
      outputSha256: measured.outputSha256,
      releasedAfterTrim: {
        lists: collected(measured.oldRows),
        items: collected(measured.oldItems),
        observedRevisions: measured.oldRows.length
      },
      checks: [
        'revision output equals fresh projection',
        'receipt identity survives neutral revisions',
        'question append/revision and trim equal fresh projection'
      ]
    })
  )
} else {
  const base = process.argv[2] ?? 'HEAD'
  const git = (args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trimEnd()
  }
  const baselineRef = git(['rev-parse', base])
  const baseline = `${git(['show', `${baselineRef}:${source}`])}\n`
  const directory = mkdtempSync(join(tmpdir(), 'tavro-question-profile-'))
  const record = {
    date: '2026-12-04',
    node: process.version,
    cpu: cpus()[0]?.model,
    baselineRef,
    baselineSourceSha256: sha(baseline),
    methodology:
      'Production source bundled with esbuild. Baseline overrides only question projection from the recorded Git commit. 8192 synthetic rows, 200 single tool-output revisions, 3 fresh processes per version. Input construction and correctness checks excluded from timing. Separate Proxy pass counts input row reads; those times are not reported. Node --expose-gc checks old revisions after stream trim. No real sessions, models, DOM or IPC.',
    variants: []
  }
  try {
    for (const variant of ['before', 'after']) {
      const bundle = join(directory, `${variant}.mjs`)
      const hashes = {}
      await build({
        stdin: {
          resolveDir: root,
          sourcefile: 'native-chat-question-profile.ts',
          loader: 'ts',
          contents: `export { createStructuredQuestionProjection } from './${source}';
          export { noteRevisedInPlace } from './src/shared/agent-session/view/revised-in-place-lists';`
        },
        bundle: true,
        platform: 'node',
        format: 'esm',
        outfile: bundle,
        logLevel: 'silent',
        plugins: [
          {
            name: 'snapshot-production',
            setup(builder) {
              builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path }) => {
                if (!path.startsWith(join(root, 'src/'))) {
                  return undefined
                }
                const file = relative(root, path)
                const contents =
                  variant === 'before' && file === source ? baseline : readFileSync(path, 'utf8')
                hashes[file] = sha(contents)
                return {
                  contents,
                  loader: path.endsWith('.tsx') ? 'tsx' : 'ts',
                  resolveDir: dirname(path)
                }
              })
            }
          }
        ]
      })
      const samples = []
      for (let repeat = 0; repeat < 3; repeat++) {
        const child = spawnSync(
          process.execPath,
          ['--expose-gc', import.meta.filename, '--sample', bundle],
          { cwd: root, encoding: 'utf8', timeout: 60000 }
        )
        assert.equal(child.status, 0, child.stderr || child.error?.message)
        samples.push(JSON.parse(child.stdout))
      }
      record.variants.push({ variant, hashes, samples })
    }
    assert.equal(
      new Set(record.variants.flatMap(({ samples }) => samples.map((s) => s.outputSha256))).size,
      1
    )
    writeFileSync(
      join(import.meta.dirname, 'question-projection-results.json'),
      `${JSON.stringify(record, null, 2)}\n`
    )
    console.log(
      JSON.stringify(
        record.variants.map(({ variant, samples }) => ({ variant, samples })),
        null,
        2
      )
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
