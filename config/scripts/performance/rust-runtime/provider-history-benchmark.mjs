import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import esbuild from 'esbuild'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '../../../..')
const rounds = Number(process.env.PROVIDER_BENCH_ROUNDS ?? 8)
const runtime = process.env.TAVRO_RUST_RUNTIME_PATH
if (!runtime) {
  throw new Error('Set TAVRO_RUST_RUNTIME_PATH to the release runtime')
}
const assetsDir = join(root, 'docs/reports/assets/2026-12-09-rust-session-history-42b')
const baselineDir = join(assetsDir, 'baseline-sources')

const sha256File = async (filePath) =>
  createHash('sha256')
    .update(await readFile(filePath))
    .digest('hex')

const percentile = (values, p) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

async function bundleJsonlVersion(outfile, useBaseline) {
  const map = useBaseline
    ? new Map([
        ['journal-legacy-import.ts', join(baselineDir, 'journal-legacy-import.ts.txt')],
        [
          'journal-legacy-transcript-stream.ts',
          join(baselineDir, 'journal-legacy-transcript-stream.ts.txt')
        ],
        ['journal-antigravity-import.ts', join(baselineDir, 'journal-antigravity-import.ts.txt')],
        ['imported-fork-tip.ts', join(baselineDir, 'imported-fork-tip.ts.txt')],
        ['journal-legacy-identity.ts', join(baselineDir, 'journal-legacy-identity.ts.txt')],
        ['adopted-transcript-source.ts', join(baselineDir, 'adopted-transcript-source.ts.txt')],
        [
          'transcript-line-decoders-claude.ts',
          join(baselineDir, 'transcript-line-decoders-claude.ts.txt')
        ]
      ])
    : new Map()

  const plugins = useBaseline
    ? [
        {
          name: 'freeze-provider-baseline',
          setup(build) {
            build.onLoad({ filter: /\.ts$/ }, async (args) => {
              const name = args.path.split('/').pop()
              const frozen = name ? map.get(name) : undefined
              if (!frozen) {
                return null
              }
              return { contents: await readFile(frozen, 'utf8'), loader: 'ts' }
            })
          }
        }
      ]
    : []

  await esbuild.build({
    entryPoints: [
      join(
        root,
        'src/main/native-chat/agent-session-journal/history-import/journal-legacy-import.ts'
      )
    ],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    outfile,
    external: ['electron', 'jsonc-parser'],
    plugins
  })
}

async function bundleSqliteVersion(outfile, useBaseline) {
  const entry = useBaseline
    ? join(root, 'src/main/native-chat/transcript-history/hermes/transcript-hermes-sqlite.ts')
    : join(root, 'src/main/native-chat/transcript-history/sqlite/rust-sqlite-history.ts')
  const entryPoints = useBaseline
    ? {
        hermes: entry,
        opencode: join(
          root,
          'src/main/native-chat/transcript-history/opencode/transcript-opencode-sqlite-query.ts'
        )
      }
    : { rust: entry }
  await esbuild.build({
    entryPoints,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    outdir: outfile,
    external: ['electron', 'jsonc-parser', 'better-sqlite3']
  })
}

async function writeLines(filePath, generator) {
  const stream = createWriteStream(filePath)
  let bytes = 0
  let count = 0
  try {
    for (const line of generator()) {
      const text = `${line}\n`
      bytes += Buffer.byteLength(text, 'utf8')
      count += 1
      if (!stream.write(text)) {
        await once(stream, 'drain')
      }
    }
    stream.end()
    await once(stream, 'finish')
  } finally {
    stream.destroy()
  }
  return { bytes, count }
}

function* claudeHeavyNoiseLines(sessionId, cwd, turns, noisePerTurn) {
  for (let i = 0; i < turns; i++) {
    for (let n = 0; n < noisePerTurn; n++) {
      yield JSON.stringify({
        type: 'progress',
        sessionId,
        cwd,
        timestamp: '2026-12-09T00:00:00.000Z',
        data: { step: n, token: 'p'.repeat(120) }
      })
    }
    yield JSON.stringify({
      type: 'user',
      uuid: `u-${i}`,
      sessionId,
      cwd,
      timestamp: '2026-12-09T00:00:01.000Z',
      message: { role: 'user', content: `Prompt number ${i} with payload` }
    })
    yield JSON.stringify({
      type: 'assistant',
      uuid: `a-${i}`,
      sessionId,
      cwd,
      timestamp: '2026-12-09T00:00:02.000Z',
      message: { role: 'assistant', content: [{ type: 'text', text: `Reply ${i}` }] }
    })
  }
}

function* ompForkLines(sessionId, cwd, turns, noisePerTurn) {
  yield JSON.stringify({ type: 'session', id: sessionId, cwd })
  for (let i = 0; i < turns; i++) {
    for (let n = 0; n < noisePerTurn; n++) {
      yield JSON.stringify({
        type: 'thinking_level_change',
        level: 'high',
        meta: 'x'.repeat(100)
      })
    }
    yield JSON.stringify({
      type: 'message',
      id: `u-${i}`,
      message: { role: 'user', content: `OMP prompt ${i}` }
    })
    yield JSON.stringify({
      type: 'message',
      id: `a-${i}`,
      message: {
        role: 'assistant',
        stopReason: 'stop',
        content: [{ type: 'text', text: `OMP reply ${i}` }]
      }
    })
  }
}

function* antigravityStepLines(turns, noisePerTurn) {
  let step = 0
  for (let i = 0; i < turns; i++) {
    for (let n = 0; n < noisePerTurn; n++) {
      yield JSON.stringify({
        step_index: step++,
        source: 'SYSTEM',
        type: 'CHECKPOINT',
        content: 'c'.repeat(140)
      })
    }
    yield JSON.stringify({
      step_index: step++,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      content: `Agy ask ${i}`,
      created_at: 1733700000000 + i
    })
    yield JSON.stringify({
      step_index: step++,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      content: `Agy answer ${i}`,
      created_at: 1733700000500 + i
    })
  }
}

async function seedHermesDb(dbPath, messageCount) {
  const script = `
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(process.argv[1]);
    db.exec(\`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY, parent_session_id TEXT, started_at REAL NOT NULL,
        source TEXT, session_key TEXT, model TEXT, model_config TEXT, cwd TEXT,
        title TEXT, ended_at REAL, end_reason TEXT, last_activity_at REAL,
        hidden INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, transcript_revision INTEGER DEFAULT 0
      );
      CREATE TABLE messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL,
        content TEXT, tool_calls TEXT, tool_call_id TEXT, reasoning TEXT, timestamp REAL NOT NULL,
        active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0, display_order INTEGER, message_uid TEXT
      );
      INSERT INTO sessions (id, parent_session_id, started_at, end_reason) VALUES ('h1', NULL, 100, 'compression');
      INSERT INTO sessions (id, parent_session_id, started_at) VALUES ('h2', 'h1', 200);
    \`);
    const ins = db.prepare('INSERT INTO messages (session_id, role, content, timestamp, active, compacted, display_order, message_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    const count = Number(process.argv[2]);
    for (let i = 0; i < count; i++) {
      const seg = i < count / 2 ? 'h1' : 'h2';
      const role = i % 2 === 0 ? 'user' : 'assistant';
      ins.run(seg, role, 'Hermes message ' + i + ' ' + 'x'.repeat(80), 1000 + i, 1, 0, i + 1, 'u-' + i);
    }
    db.exec('COMMIT');
    db.close();
  `
  await run(process.execPath, ['-e', script, dbPath, String(messageCount)])
}

async function seedOpenCodeDb(dbPath, messageCount) {
  const script = `
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(process.argv[1]);
    db.exec(\`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created REAL, time_updated INTEGER, data TEXT);
      CREATE TABLE part (id TEXT PRIMARY KEY, session_id TEXT, message_id TEXT, time_updated INTEGER, data TEXT);
      INSERT INTO session (id, directory) VALUES ('oc-bench', '/repo/oc');
    \`);
    const insM = db.prepare('INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)');
    const insP = db.prepare('INSERT INTO part (id, session_id, message_id, time_updated, data) VALUES (?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    const count = Number(process.argv[2]);
    for (let i = 0; i < count; i++) {
      const id = 'm-' + i;
      const role = i % 2 === 0 ? 'user' : 'assistant';
      insM.run(id, 'oc-bench', 1000 + i, 2000 + i, JSON.stringify({ role, time: { completed: 2000 + i }, finish: 'stop' }));
      insP.run('p-' + i + '-a', 'oc-bench', id, 2001 + i, JSON.stringify({ type: 'text', text: 'OpenCode body ' + i + ' ' + 'y'.repeat(80) }));
    }
    db.exec('COMMIT');
    db.close();
  `
  await run(process.execPath, ['-e', script, dbPath, String(messageCount)])
}

async function runSample(runnerScript, args, env) {
  const { stdout } = await run(process.execPath, [runnerScript, ...args], {
    env: { ...process.env, ...env },
    maxBuffer: 16 * 1024 * 1024
  })
  return JSON.parse(stdout.trim())
}

async function main() {
  const work = await mkdtemp(join(tmpdir(), 'tavro-42b-bench-'))
  try {
    const oldJsonlBundle = join(work, 'old-jsonl.cjs')
    const newJsonlBundle = join(work, 'new-jsonl.cjs')
    const oldSqliteDir = join(work, 'old-sqlite')
    const newSqliteDir = join(work, 'new-sqlite')
    await Promise.all([
      bundleJsonlVersion(oldJsonlBundle, true),
      bundleJsonlVersion(newJsonlBundle, false),
      bundleSqliteVersion(oldSqliteDir, true),
      bundleSqliteVersion(newSqliteDir, false)
    ])

    const claudeFile = join(work, 'claude-bench.jsonl')
    const ompFile = join(work, 'omp-bench.jsonl')
    const agyConvDir = join(work, 'agy-bench', '.system_generated', 'logs')
    await mkdir(agyConvDir, { recursive: true })
    const agyFile = join(agyConvDir, 'transcript.jsonl')
    const hermesDb = join(work, 'hermes.db')
    const opencodeDb = join(work, 'opencode.db')

    const [claudeMeta, ompMeta, agyMeta] = await Promise.all([
      writeLines(claudeFile, () => claudeHeavyNoiseLines('claude-bench', work, 1000, 38)),
      writeLines(ompFile, () => ompForkLines('omp-bench', work, 1000, 28)),
      writeLines(agyFile, () => antigravityStepLines(1000, 28)),
      seedHermesDb(hermesDb, 2000),
      seedOpenCodeDb(opencodeDb, 2000)
    ])

    const runnerScript = join(work, 'runner.cjs')
    await writeFile(
      runnerScript,
      `
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');

async function main() {
  const [kind, mode, bundlePath, targetPath, sessionId, cwd] = process.argv.slice(2);
  const start = performance.now();
  let output;
  if (kind === 'jsonl') {
    const mod = require(bundlePath);
    output = await mod.prepareLegacyTranscriptImport({
      agent: mode,
      sessionId,
      options: mode === 'antigravity'
        ? { filePath: targetPath }
        : { filePath: targetPath, source: { providerSessionId: sessionId, workspaceCwd: cwd } }
    });
  } else if (kind === 'hermes-old') {
    const mod = require(bundlePath);
    output = mod.readHermesChatTranscript({ dbPath: targetPath, sessionId });
  } else if (kind === 'hermes-new') {
    const mod = require(bundlePath);
    output = await mod.readHermesHistoryViaRust({ dbPath: targetPath, sessionId });
  } else if (kind === 'opencode-old') {
    const mod = require(bundlePath);
    output = mod.readOpenCodeTranscriptPage({ dbPath: targetPath, sessionId, limit: 500 });
  } else if (kind === 'opencode-new') {
    const mod = require(bundlePath);
    output = await mod.readOpenCodePageViaRust({ dbPath: targetPath, sessionId, limit: 500 });
  }
  const durationMs = performance.now() - start;
  const hash = createHash('sha256').update(JSON.stringify(output)).digest('hex');
  const rssBytes = process.memoryUsage.rss();
  process.stdout.write(JSON.stringify({ durationMs, hash, rssBytes }));
}
main().catch((err) => { console.error(err); process.exit(1); });
`,
      'utf8'
    )

    const scenarios = [
      {
        name: 'claude-heavy-noise',
        meta: claudeMeta,
        oldArgs: ['jsonl', 'claude', oldJsonlBundle, claudeFile, 'claude-bench', work],
        newArgs: ['jsonl', 'claude', newJsonlBundle, claudeFile, 'claude-bench', work]
      },
      {
        name: 'omp-fork-history',
        meta: ompMeta,
        oldArgs: ['jsonl', 'omp', oldJsonlBundle, ompFile, 'omp-bench', work],
        newArgs: ['jsonl', 'omp', newJsonlBundle, ompFile, 'omp-bench', work]
      },
      {
        name: 'antigravity-steps',
        meta: agyMeta,
        oldArgs: ['jsonl', 'antigravity', oldJsonlBundle, agyFile, 'agy-bench', work],
        newArgs: ['jsonl', 'antigravity', newJsonlBundle, agyFile, 'agy-bench', work]
      },
      {
        name: 'hermes-sqlite-2k',
        meta: { messages: 2000 },
        oldArgs: ['hermes-old', 'hermes', join(oldSqliteDir, 'hermes.js'), hermesDb, 'h1', work],
        newArgs: ['hermes-new', 'hermes', join(newSqliteDir, 'rust.js'), hermesDb, 'h1', work]
      },
      {
        name: 'opencode-sqlite-v1-page',
        meta: { messages: 2000, limit: 500 },
        oldArgs: [
          'opencode-old',
          'opencode',
          join(oldSqliteDir, 'opencode.js'),
          opencodeDb,
          'oc-bench',
          work
        ],
        newArgs: [
          'opencode-new',
          'opencode',
          join(newSqliteDir, 'rust.js'),
          opencodeDb,
          'oc-bench',
          work
        ]
      }
    ]

    const env = {
      TAVRO_RUST_RUNTIME_PATH: runtime,
      TAVRO_BACKGROUND_LAUNCH: '1',
      NODE_PATH: join(root, 'node_modules')
    }
    const results = []
    for (const scenario of scenarios) {
      // 1 warmup each
      const wOld = await runSample(runnerScript, scenario.oldArgs, env)
      const wNew = await runSample(runnerScript, scenario.newArgs, env)
      if (wOld.hash !== wNew.hash) {
        throw new Error(
          `Hash mismatch on warmup for ${scenario.name}: ${wOld.hash} vs ${wNew.hash}`
        )
      }
      const oldSamples = []
      const newSamples = []
      for (let r = 0; r < rounds; r++) {
        if (r % 2 === 0) {
          oldSamples.push(await runSample(runnerScript, scenario.oldArgs, env))
          newSamples.push(await runSample(runnerScript, scenario.newArgs, env))
        } else {
          newSamples.push(await runSample(runnerScript, scenario.newArgs, env))
          oldSamples.push(await runSample(runnerScript, scenario.oldArgs, env))
        }
      }
      const allMatch =
        oldSamples.every((s) => s.hash === wOld.hash) &&
        newSamples.every((s) => s.hash === wOld.hash)
      if (!allMatch) {
        throw new Error(`Hash mismatch across rounds for ${scenario.name}`)
      }
      const oldMs = oldSamples.map((s) => s.durationMs)
      const newMs = newSamples.map((s) => s.durationMs)
      const oldRss = oldSamples.map((s) => s.rssBytes)
      const newRss = newSamples.map((s) => s.rssBytes)
      const oldMed = median(oldMs)
      const newMed = median(newMs)
      results.push({
        name: scenario.name,
        meta: scenario.meta,
        hash: wOld.hash,
        hashParity: true,
        rounds,
        oldMedianMs: Number(oldMed.toFixed(3)),
        newMedianMs: Number(newMed.toFixed(3)),
        medianDeltaPct: Number((((newMed - oldMed) / oldMed) * 100).toFixed(2)),
        oldP95Ms: Number(percentile(oldMs, 0.95).toFixed(3)),
        newP95Ms: Number(percentile(newMs, 0.95).toFixed(3)),
        oldMedianNodeRssMiB: Number((median(oldRss) / (1024 * 1024)).toFixed(2)),
        newMedianNodeRssMiB: Number((median(newRss) / (1024 * 1024)).toFixed(2)),
        rawSamples: { old: oldSamples, new: newSamples }
      })
    }

    const report = {
      generatedAt: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      nodeVersion: process.version,
      runtimePath: runtime,
      runtimeSha256: await sha256File(runtime),
      rounds,
      limitations: [
        'RSS measures Node parent process.memoryUsage.rss() only; Rust child process RSS is not included.',
        'Synthetic macOS arm64 corpus; Windows/Linux and WSL guest helpers are not benchmarked here.'
      ],
      scenarios: results
    }

    const outPath = process.env.PROVIDER_BENCH_OUTPUT ?? join(assetsDir, 'benchmark-final.json')
    await mkdir(assetsDir, { recursive: true })
    await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    console.log(
      JSON.stringify(
        results.map((entry) => {
          const copy = { ...entry }
          delete copy.rawSamples
          return copy
        }),
        null,
        2
      )
    )
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
