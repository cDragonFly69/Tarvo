import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { setEnvironmentData } from 'node:worker_threads'
import { build } from 'esbuild'
import { parse } from 'smol-toml'

const root = process.cwd()
const output = process.argv[2]
const suppliedWorker = process.argv[3] && resolve(process.argv[3])
const directory = await mkdtemp(join(tmpdir(), 'tavro-codex-config-'))
const initial = resolve('docs/reports/assets/2026-12-08-codex-config-off-main/initial-sources')
const settings = 'src/main/codex/configuration/settings/'
const source =
  'model = "fixture-original"\nmodel_provider="custom"\nforced_login_method="api"\ncli_auth_credentials_store="keyring"\nopenai_base_url="https://fixture.invalid/v1"\n'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const require = createRequire(import.meta.url)
const workers = []
const keepAlive = setInterval(() => {}, 1000)
let heartbeat

async function snapshot(path) {
  const files = {}
  async function visit(current) {
    for (const entry of (await readdir(current)).sort()) {
      const file = join(current, entry)
      const stat = await lstat(file)
      if (stat.isSymbolicLink()) {
        files[relative(path, file)] = { link: await readlink(file) }
      } else if (stat.isDirectory()) {
        await visit(file)
      } else {
        files[relative(path, file)] = {
          contents: await readFile(file, 'utf8'),
          mode: stat.mode & 0o777
        }
      }
    }
  }
  await visit(path)
  return files
}

async function homesAt(path, marker = true) {
  const homes = { runtimeHomePath: join(path, 'managed'), systemHomePath: join(path, 'system') }
  await mkdir(homes.runtimeHomePath, { recursive: true })
  await mkdir(homes.systemHomePath, { recursive: true })
  await writeFile(join(homes.systemHomePath, 'config.toml'), source)
  if (marker) {
    await writeFile(join(homes.runtimeHomePath, '.tavro-managed-home-linked'), 'fixture-account\n')
  }
  return homes
}

async function stopWorkers() {
  await Promise.all(
    workers.filter((worker) => worker.threadId !== -1).map((worker) => worker.terminate())
  )
  assert.ok(workers.every((worker) => worker.threadId === -1))
}

async function bundle(contents, outfile, plugins = []) {
  return build({
    stdin: { contents, resolveDir: root, loader: 'ts' },
    outfile,
    platform: 'node',
    format: 'cjs',
    bundle: true,
    metafile: true,
    logLevel: 'silent',
    plugins
  })
}

async function builtWorkerFiles(file, files = {}) {
  if (files[file]) {
    return files
  }
  const code = await readFile(file, 'utf8')
  files[file] = digest(code)
  for (const match of code.matchAll(/require\(["'](\.[^"']+)["']\)/g)) {
    await builtWorkerFiles(resolve(dirname(file), match[1]), files)
  }
  return files
}

try {
  const workerEntry = suppliedWorker ?? join(directory, 'worker-real.cjs')
  if (!suppliedWorker) {
    await build({
      entryPoints: [
        resolve('src/main/codex/trust/project-trust/codex-project-trust-worker-entry.ts')
      ],
      outfile: workerEntry,
      platform: 'node',
      format: 'cjs',
      bundle: true,
      logLevel: 'silent'
    })
  }
  const workerAlias = join(directory, 'codex-project-trust-worker-entry.js')
  await symlink(workerEntry, workerAlias)
  const clientFile = join(directory, 'client.cjs')
  const clientBuild = await bundle(
    `
    export * from './${settings}codex-config-mirror-off-main';
    export { observeWorkerThreads } from './src/main/worker-threads/worker-thread-spawn';
    export { withFileContentObservation } from './src/main/filesystem/file-content-observation';
    export { runExclusivelyForCodexTrustConfig } from './src/main/codex/trust/toml/codex-trust-config-mutation-queue';
  `,
    clientFile
  )
  const baselineFile = join(directory, 'baseline.cjs')
  const baselineOverrides = []
  const baselineBuild = await bundle(
    `
    export * from './${settings}codex-config-mirror';
    export { isCodexNativeSourceCheckPending } from './${settings}codex-native-source-check';
  `,
    baselineFile,
    [
      {
        name: 'frozen-config-source',
        setup(builder) {
          builder.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
            const original = join(initial, `${relative(root, path)}.txt`)
            try {
              const contents = await readFile(original, 'utf8')
              baselineOverrides.push({ path: relative(root, path), sha256: digest(contents) })
              return { contents, loader: 'ts', resolveDir: dirname(path) }
            } catch (error) {
              if (error.code !== 'ENOENT') {
                throw error
              }
              return undefined
            }
          })
        }
      }
    ]
  )
  const client = require(clientFile)
  const baseline = require(baselineFile)
  let enteredRead
  client.observeWorkerThreads({
    beforeSpawn() {},
    spawned(worker) {
      workers.push(worker)
      worker.on('message', (message) => {
        if (message.probe === 'config-read') {
          enteredRead?.resolve()
        }
      })
    }
  })
  const adapters = [
    {
      mirror: baseline.syncSystemConfigIntoManagedCodexHome,
      legacy: baseline.syncSystemConfigIntoLegacySharedCodexHome,
      guard: baseline.ensureCodexDaemonSocketGuard
    },
    {
      mirror: client.syncSystemConfigIntoManagedCodexHomeOffMain,
      legacy: client.syncSystemConfigIntoLegacySharedCodexHomeOffMain,
      guard: client.ensureCodexDaemonSocketGuardOffMain
    }
  ]
  const comparisons = []
  for (const scenario of [
    'oauth-promotion',
    'system-default',
    'legacy-one-way',
    'daemon-guard',
    'invalid-marker'
  ]) {
    const caseRoot = join(directory, scenario)
    const arms = []
    for (const [arm, api] of adapters.entries()) {
      await rm(caseRoot, { recursive: true, force: true })
      const homes = await homesAt(
        caseRoot,
        scenario !== 'system-default' && scenario !== 'legacy-one-way'
      )
      const runtimeFile = join(homes.runtimeHomePath, 'config.toml')
      const systemFile = join(homes.systemHomePath, 'config.toml')
      const baselinePath = join(homes.runtimeHomePath, '.tavro-config-settings-baseline.json')
      const captures = []
      const capture = async (value) => {
        if (arm === 0) {
          const deadline = Date.now() + 5000
          while (baseline.isCodexNativeSourceCheckPending(homes.runtimeHomePath)) {
            assert.ok(Date.now() < deadline, 'Baseline source confirmation must finish')
            await delay(5)
          }
        }
        captures.push({ value: value ?? null, files: await snapshot(caseRoot) })
      }
      if (scenario === 'daemon-guard') {
        await capture(await api.guard(homes.runtimeHomePath))
        assert.equal(parse(await readFile(runtimeFile, 'utf8')).features.daemon_auto_start, false)
      } else if (scenario === 'invalid-marker') {
        await mkdir(join(homes.runtimeHomePath, '.tavro-managed-home'))
        await capture(await api.mirror(homes))
        assert.equal(captures[0].value, false)
        assert.equal(await readFile(systemFile, 'utf8'), source)
        assert.equal(captures[0].files['managed/config.toml'], undefined)
      } else {
        await capture(await api.mirror(homes))
        assert.equal(captures[0].value, true)
        const first = await readFile(runtimeFile, 'utf8')
        assert.equal(
          parse(first).model_provider,
          scenario === 'oauth-promotion' ? 'openai' : 'custom'
        )
        assert.equal(await readFile(systemFile, 'utf8'), source)
        await capture(await api.mirror(homes))
        assert.equal(await readFile(runtimeFile, 'utf8'), first)
        if (scenario === 'oauth-promotion') {
          await writeFile(runtimeFile, first.replace('fixture-original', 'fixture-edited'))
          await capture(await api.mirror(homes))
          assert.equal(
            await readFile(systemFile, 'utf8'),
            source.replace('fixture-original', 'fixture-edited')
          )
          await rm(systemFile)
          const before = await readFile(runtimeFile, 'utf8')
          await capture(await api.mirror(homes))
          assert.equal(await readFile(runtimeFile, 'utf8'), before)
          assert.equal(captures.at(-1).files['system/config.toml'], undefined)
        } else if (scenario === 'legacy-one-way') {
          const previousBaseline = await readFile(baselinePath, 'utf8')
          await writeFile(runtimeFile, first.replace('fixture-original', 'retired-pane-edit'))
          await writeFile(systemFile, source.replace('fixture-original', 'live-system-edit'))
          await capture(await api.legacy(homes))
          assert.equal(parse(await readFile(runtimeFile, 'utf8')).model, 'live-system-edit')
          assert.equal(
            await readFile(systemFile, 'utf8'),
            source.replace('fixture-original', 'live-system-edit')
          )
          assert.equal(await readFile(baselinePath, 'utf8'), previousBaseline)
        }
      }
      arms.push(captures)
      await stopWorkers()
    }
    assert.deepEqual(
      arms[1],
      arms[0],
      `${scenario}: complete output must match the frozen implementation`
    )
    comparisons.push({
      scenario,
      snapshots: arms[0],
      baselineSha256: digest(JSON.stringify(arms[0])),
      workerSha256: digest(JSON.stringify(arms[1]))
    })
  }

  const homes = await homesAt(join(directory, 'concurrent'))
  const systemFile = join(homes.systemHomePath, 'config.toml')
  const runtimeFile = join(homes.runtimeHomePath, 'config.toml')
  const barrier = new Int32Array(new SharedArrayBuffer(8))
  barrier[1] = 1
  setEnvironmentData('tavro-config-read-probe', { buffer: barrier.buffer, path: systemFile })
  await rm(workerAlias)
  // Only pauses one real read; its bytes and every write still come from the production worker.
  await writeFile(
    workerAlias,
    `
    const fs = require('node:fs');
    const { getEnvironmentData, parentPort } = require('node:worker_threads');
    const probe = getEnvironmentData('tavro-config-read-probe');
    const state = new Int32Array(probe.buffer);
    const read = fs.readFileSync;
    fs.readFileSync = function(path, ...options) {
      const bytes = read.call(this, path, ...options);
      if (String(path) === probe.path && Atomics.compareExchange(state, 1, 1, 0) === 1) {
        parentPort.postMessage({ probe: 'config-read' });
        if (Atomics.wait(state, 0, 0, 5000) === 'timed-out') throw new Error('Config probe release timed out');
      }
      return bytes;
    };
    require(${JSON.stringify(workerEntry)});
  `
  )
  enteredRead = Promise.withResolvers()
  let beats = 0
  heartbeat = setInterval(() => beats++, 5)
  const observed = client.withFileContentObservation(
    [{ digest: digest(source), aliases: [systemFile] }],
    new Map(),
    () => client.syncSystemConfigIntoManagedCodexHomeOffMain(homes)
  )
  await Promise.race([
    enteredRead.promise,
    delay(5000).then(() => {
      throw new Error('Worker did not reach read barrier')
    })
  ])
  beats = 0
  await writeFile(systemFile, source.replace('fixture-original', 'external-edit'))
  await delay(40)
  const beatsBeforeRelease = beats
  Atomics.store(barrier, 0, 1)
  Atomics.notify(barrier, 0)
  const observation = await observed
  clearInterval(heartbeat)
  heartbeat = undefined
  assert.ok(beatsBeforeRelease > 0)
  assert.equal(observation.matches, false)
  assert.equal(observation.value, true)
  assert.equal(parse(await readFile(runtimeFile, 'utf8')).model, 'external-edit')
  assert.equal(parse(await readFile(systemFile, 'utf8')).model, 'external-edit')

  const stable = await client.runExclusivelyForCodexTrustConfig(runtimeFile, () =>
    client.runExclusivelyForCodexTrustConfig(systemFile, async () =>
      client.withFileContentObservation(
        [{ digest: digest(await readFile(systemFile)), aliases: [systemFile] }],
        new Map(),
        () => client.syncSystemConfigIntoManagedCodexHomeOffMain(homes)
      )
    )
  )
  assert.deepEqual(stable, { value: true, matches: true })
  await stopWorkers()
  setEnvironmentData('tavro-config-read-probe', undefined)
  await rm(workerAlias)
  const beforeFailure = await snapshot(join(directory, 'concurrent'))
  const failedObservation = await client.withFileContentObservation(
    [{ digest: digest(await readFile(systemFile)), aliases: [systemFile] }],
    new Map(),
    async () => {
      await assert.rejects(
        client.syncSystemConfigIntoManagedCodexHomeOffMain(homes),
        /Cannot find module/
      )
      assert.ok(workers.every((worker) => worker.threadId === -1))
      return 'refused'
    }
  )
  assert.deepEqual(failedObservation, { value: 'refused', matches: false })
  assert.deepEqual(await snapshot(join(directory, 'concurrent')), beforeFailure)
  const result = {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    worker: {
      path: workerEntry,
      sha256: digest(await readFile(workerEntry)),
      suppliedBuild: Boolean(suppliedWorker)
    },
    builtWorkerFiles: await builtWorkerFiles(workerEntry),
    comparisons,
    invariants: {
      completeSnapshotsMatch: comparisons.reduce((count, item) => count + item.snapshots.length, 0),
      externalEditPreserved: true,
      concurrentObservationInvalidated: true,
      stableObservationAdopted: true,
      nestedMutationLanesComplete: true,
      missingWorkerRejectsAfterExit: true,
      missingWorkerPreservesAllFiles: true,
      missingWorkerInvalidatesObservation: true,
      allWorkersExited: true
    },
    readBarrier: { releaseDelayMs: 40, heartbeatsBeforeRelease: beatsBeforeRelease },
    baselineOverrides: baselineOverrides.sort((a, b) => a.path.localeCompare(b.path)),
    bundledSources: [
      ...new Set([
        ...Object.keys(clientBuild.metafile.inputs),
        ...Object.keys(baselineBuild.metafile.inputs)
      ])
    ].sort()
  }
  if (output) {
    await writeFile(output, `${JSON.stringify(result, null, 2)}\n`)
  }
  console.log(
    JSON.stringify(
      { worker: result.worker, invariants: result.invariants, readBarrier: result.readBarrier },
      null,
      2
    )
  )
} finally {
  clearInterval(heartbeat)
  setEnvironmentData('tavro-config-read-probe', undefined)
  await stopWorkers()
  clearInterval(keepAlive)
  await rm(directory, { recursive: true, force: true })
}
