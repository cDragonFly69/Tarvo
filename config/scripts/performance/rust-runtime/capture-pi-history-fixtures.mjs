import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { bundlePiHistory, root } from './pi-history-bundle.mjs'

const time = '2026-12-08T00:00:00.000Z'
const header = (version = 3) => JSON.stringify({ type: 'session', version, id: 'fixture' })
const message = (id, parentId, text = id, role = 'user') =>
  JSON.stringify({
    type: 'message',
    id,
    parentId,
    timestamp: time,
    message: { role, content: [{ type: 'text', text }] }
  })
const summary = (id, parentId, firstKeptEntryId) =>
  JSON.stringify({
    type: 'compaction',
    id,
    parentId,
    firstKeptEntryId,
    summary: '已压缩',
    timestamp: time
  })
const cases = [
  {
    name: 'unpaired-surrogate-identities-use-original-sqlite-semantics',
    lines: [header(), message('\ud800', null), message('leaf', '\ud800')]
  },
  {
    name: 'replacement-and-surrogate-identities-collide',
    lines: [header(), message('\ud800', null), message('\ufffd', null)]
  },
  {
    name: 'unpaired-unknown-key-and-deep-body',
    lines: [
      header(),
      message('leaf', null).replace(
        '"id":',
        `"\\ud800":0,"deep":${'['.repeat(200)}0${']'.repeat(200)},"id":`
      )
    ]
  },
  {
    name: 'active-branch-excludes-siblings',
    lines: [header(), message('a', null), message('side', 'a'), message('leaf', 'a')]
  },
  {
    name: 'compaction-keeps-required-history',
    lines: [
      header(),
      message('a', null),
      message('b', 'a'),
      message('side', 'b'),
      summary('cut', 'b', 'b'),
      message('leaf', 'cut')
    ]
  },
  {
    name: 'latest-compaction-wins',
    lines: [
      header(),
      message('a', null),
      summary('cut1', 'a', 'a'),
      message('b', 'cut1'),
      summary('cut2', 'b', 'b'),
      message('leaf', 'cut2')
    ]
  },
  {
    name: 'v1-indexes-include-headers-exclude-malformed',
    lines: [
      header(1),
      message('ignored', null, 'first'),
      '{broken',
      message('ignored', null, 'kept'),
      JSON.stringify({ type: 'compaction', firstKeptEntryIndex: 2, summary: 'compact-v1' }),
      message('ignored', null, 'after')
    ]
  },
  {
    name: 'v1-unresolved-kept-index',
    lines: [
      header(1),
      message('a', null),
      JSON.stringify({ type: 'compaction', firstKeptEntryIndex: 1.5, summary: 'summary' }),
      message('b', null)
    ]
  },
  { name: 'missing-parent-retains-child', lines: [header(), message('leaf', 'absent')] },
  {
    name: 'unicode-summaries-and-system-suppression',
    lines: [
      header(),
      message('用户🧭', null, '中文😀'),
      message('hidden', '用户🧭', 'system', 'system'),
      JSON.stringify({
        type: 'branch_summary',
        id: 'leaf',
        parentId: 'hidden',
        summary: '分支👩‍💻',
        timestamp: time
      })
    ]
  },
  {
    name: 'duplicate-keys-last-wins',
    lines: [header(), message('a', null).replace('"id":"a"', '"id":"discard","id":"a"')]
  },
  {
    name: 'escaped-keys-and-javascript-json-body',
    lines: [
      header(),
      message('a', null, '\ud800')
        .replace('"id":"a"', '"i\\u0064":"a"')
        .replace('"message":', '"unused":1e400,"message":')
    ]
  },
  {
    name: 'infinite-version-and-unresolved-index',
    lines: [header().replace('"version":3', '"version":1e400'), message('a', null)]
  },
  {
    name: 'metadata-and-invalid-lines',
    lines: [
      header(),
      '',
      '[]',
      'null',
      '{broken',
      JSON.stringify({ type: 'model_change', id: 'meta', parentId: null }),
      message('leaf', 'meta')
    ]
  },
  { name: 'duplicate-identity-refused', lines: [header(), message('a', null), message('a', null)] },
  { name: 'cycle-refused', lines: [header(), message('a', 'b'), message('b', 'a')] },
  {
    name: 'missing-parent-field-refused',
    lines: [header(), JSON.stringify({ type: 'message', id: 'a' })]
  }
]

const directory = await mkdtemp(join(tmpdir(), 'tavro-pi-capture-'))
try {
  const bundle = join(directory, 'baseline.cjs')
  const sourceHashes = await bundlePiHistory(bundle, true)
  const { createPiTranscriptCollector } = await import(pathToFileURL(bundle).href)
  for (const fixture of cases) {
    const collector = createPiTranscriptCollector(
      (message, identity) => ({ message, identity }),
      (line, index) => ({ line, index })
    )
    const expected = []
    try {
      fixture.lines.forEach((line, index) => collector.record(line, `fixture:${index}`, index))
      await collector.project((item) => expected.push(item))
      fixture.expected = expected
    } catch (error) {
      fixture.error = error.message
    } finally {
      collector.close()
    }
  }
  const output = join(root, 'native/tavro-rust/crates/tavro-history/tests/fixtures/pi-history.json')
  await mkdir(join(output, '..'), { recursive: true })
  await writeFile(output, `${JSON.stringify({ sourceHashes, cases }, null, 2)}\n`)
  process.stdout.write(`Saved ${cases.length} original Pi history results.\n`)
} finally {
  await rm(directory, { recursive: true, force: true })
}
