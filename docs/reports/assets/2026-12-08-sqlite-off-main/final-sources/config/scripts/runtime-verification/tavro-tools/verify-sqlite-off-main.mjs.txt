import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'

const root = process.cwd()
const entry = resolve(process.argv[2] ?? 'out/main/tavro-tool-database-worker-entry.js')
const output = process.argv[3]
const directory = await mkdtemp(join(tmpdir(), 'tavro-sqlite-isolation-'))
const source = 'src/main/tavro-tools/'
const schema = 'CREATE TABLE receipts(id INTEGER PRIMARY KEY, body TEXT NOT NULL)'

async function fingerprint(files) {
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [
        file,
        createHash('sha256')
          .update(await readFile(file))
          .digest('hex')
      ])
    )
  )
}

async function builtWorkerFiles(file, seen = new Set()) {
  if (seen.has(file)) {
    return seen
  }
  seen.add(file)
  const code = await readFile(file, 'utf8')
  for (const match of code.matchAll(/require\(["'](\.[^"']+)["']\)/g)) {
    await builtWorkerFiles(resolve(dirname(file), match[1]), seen)
  }
  return seen
}

let database
let inspection
const workers = []
// Production workers do not keep the app alive; the standalone probe owns its lifetime.
const keepAlive = setInterval(() => {}, 1000)
try {
  const client = join(directory, 'client.cjs')
  const bundle = await build({
    stdin: {
      contents: `export { ToolDatabase } from './${source}tavro-tool-db';
        export { spawnWorkerThread } from './src/main/worker-threads/worker-thread-spawn';
        export { UsageScanWorkerClient } from './src/main/usage/scan-worker/usage-scan-worker-client';
        export * from './${source}tavro-tool-shutdown';`,
      resolveDir: root,
      loader: 'ts'
    },
    outfile: client,
    platform: 'node',
    format: 'cjs',
    bundle: true,
    metafile: true,
    logLevel: 'silent'
  })
  const {
    ToolDatabase,
    spawnWorkerThread,
    UsageScanWorkerClient,
    registerTavroToolShutdown,
    shutdownTavroTools,
    assertTavroToolAdmission
  } = createRequire(import.meta.url)(client)
  database = new ToolDatabase(directory, 'image-studio.sqlite', schema, () => {
    const worker = spawnWorkerThread(entry, { name: 'tavro-tool-database' })
    workers.push(worker)
    return worker
  })
  await database.all('SELECT 1')
  inspection = new DatabaseSync(join(directory, 'tavro-tools/image-studio.sqlite'))

  await assert.rejects(
    database.write([
      { sql: 'INSERT INTO receipts VALUES (?, ?)', parameters: [-1, 'must roll back'] },
      {
        sql: 'UPDATE receipts SET body = ? WHERE id = ?',
        parameters: ['missing', -2],
        requireChanges: 1
      }
    ]),
    /precondition changed/
  )
  assert.equal(inspection.prepare('SELECT COUNT(*) AS count FROM receipts').get().count, 0)
  await assert.rejects(
    database.write([
      {
        sql: 'INSERT INTO receipts VALUES (?, ?)',
        parameters: [-1, new Uint8Array(64 * 1024 * 1024 + 1)]
      }
    ]),
    /pending data exceeds/
  )

  // Hold a real writer lock while the parent event loop releases it and services heartbeats.
  await database.all('PRAGMA busy_timeout = 2000')
  inspection.exec('BEGIN IMMEDIATE')
  const started = performance.now()
  const writes = Array.from({ length: 65 }, (_, id) =>
    database.write([
      { sql: 'INSERT INTO receipts VALUES (?, ?)', parameters: [id, `receipt-${id}`] }
    ])
  )
  await assert.rejects(database.all('SELECT 1'), /queue is full/)
  let beats = 0
  const heartbeat = setInterval(() => beats++, 5)
  const closing = database.close()
  let beatsBeforeUnlock
  try {
    await assert.rejects(database.all('SELECT 1'), /closing/)
    await delay(100)
    beatsBeforeUnlock = beats
    inspection.exec('COMMIT')
    await Promise.all(writes)
    await closing
  } finally {
    clearInterval(heartbeat)
    if (inspection.isTransaction) {
      inspection.exec('ROLLBACK')
    }
  }
  assert.ok(beatsBeforeUnlock > 0, 'The parent event loop must progress while SQLite waits')
  const rows = inspection.prepare('SELECT * FROM receipts ORDER BY id').all()
  assert.deepEqual(
    rows.map(({ id, body }) => [id, body]),
    Array.from({ length: 65 }, (_, id) => [id, `receipt-${id}`])
  )
  assert.ok(workers.every((worker) => worker.threadId === -1))

  const missing = new UsageScanWorkerClient({
    workerFactory: () => {
      const worker = spawnWorkerThread(join(directory, 'missing-worker.cjs'), {
        name: 'tavro-usage-scan'
      })
      workers.push(worker)
      return worker
    }
  })
  try {
    await assert.rejects(missing.antigravity(directory, []), /Cannot find module/)
  } finally {
    await missing.dispose()
  }
  assert.ok(workers.every((worker) => worker.threadId === -1))

  const releases = Promise.withResolvers()
  const stopped = []
  registerTavroToolShutdown('database', async () => {
    await releases.promise
    stopped.push('database')
  })
  registerTavroToolShutdown('failed-service', () => {
    throw new Error('fixture failure')
  })
  const shutdown = shutdownTavroTools()
  assert.equal(shutdownTavroTools(), shutdown)
  assert.throws(assertTavroToolAdmission, /shutting down/)
  releases.resolve()
  await assert.rejects(
    shutdown,
    (error) => error instanceof AggregateError && error.errors.length === 1
  )
  assert.deepEqual(stopped, ['database'])

  const result = {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    entry,
    checks: {
      transactionRollback: true,
      pendingBytesRejected: true,
      queueOverflowRejected: true,
      writesCompletedBeforeClose: rows.length,
      workerExited: true,
      missingUsageWorkerRejectsAndExits: true,
      shutdownRejectsAdmissionAndRetainsErrors: true
    },
    lockProbe: {
      configuredBusyTimeoutMs: 2000,
      releaseTimerMs: 100,
      parentHeartbeatsBeforeUnlock: beatsBeforeUnlock,
      elapsedMs: performance.now() - started
    },
    rowsSha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    builtWorkerHashes: await fingerprint([...(await builtWorkerFiles(entry))]),
    clientSourceHashes: await fingerprint(
      Object.keys(bundle.metafile.inputs).filter((file) => file !== '<stdin>')
    )
  }
  if (output) {
    await writeFile(output, `${JSON.stringify(result, null, 2)}\n`)
  }
  console.log(JSON.stringify(result, null, 2))
} finally {
  try {
    if (inspection?.isTransaction) {
      inspection.exec('ROLLBACK')
    }
    await database?.close()
    inspection?.close()
    await Promise.all(
      workers.filter((worker) => worker.threadId !== -1).map((worker) => worker.terminate())
    )
    await rm(directory, { recursive: true, force: true })
  } finally {
    clearInterval(keepAlive)
  }
}
