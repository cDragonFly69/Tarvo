import { build } from 'esbuild'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Worker } from 'node:worker_threads'
import { expect, test } from 'vitest'
import type { CcSwitchRoute } from '../../shared/cc-switch/cc-switch-types'
import SyncDatabase from '../sqlite/sync-database'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { listCcSwitchProviders } from './cc-switch-provider'
import { CcSwitchRouteWorkerClient } from './cc-switch-route-worker-client'

test('binds CC Switch routes on a real reader worker without exposing credentials or hiding errors', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-cc-switch-worker-'))
  const dbPath = join(directory, 'cc-switch.db')
  const entryPath = join(directory, 'foreign-sqlite-reader-entry.cjs')
  const workers: Worker[] = []
  const responses: unknown[] = []
  let client: CcSwitchRouteWorkerClient | undefined
  try {
    await build({
      entryPoints: [resolve('src/main/foreign-sqlite-readers/foreign-sqlite-reader-entry.ts')],
      outfile: entryPath,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent'
    })
    const database = new SyncDatabase(dbPath)
    try {
      database.exec(`CREATE TABLE providers (
        id TEXT, app_type TEXT, name TEXT, is_current INTEGER, sort_index INTEGER,
        created_at INTEGER, settings_config TEXT, category TEXT, PRIMARY KEY(id, app_type)
      )`)
      database.prepare('INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        'fixture',
        'codex',
        'Fixture provider',
        1,
        1,
        1,
        JSON.stringify({
          auth: { OPENAI_API_KEY: 'fixture-worker-credential' },
          config:
            'model = "fixture-model"\nmodel_provider = "fixture-provider"\n[model_providers."fixture-provider"]\nbase_url = "https://worker.synthetic.invalid/v1"\nwire_api = "responses"',
          modelCatalog: { models: [{ id: 'fixture-model', reasoningLevels: ['high'] }] }
        }),
        null
      )
      database.prepare('INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        'kernex',
        'dsh',
        'kernex',
        0,
        2,
        2,
        JSON.stringify({
          api: 'anthropic-messages',
          displayName: 'kernex',
          baseURL: 'http://192.168.0.103:9001',
          apiKeyEnv: 'CC_SWITCH_DSH_KERNEX',
          options: { apiKey: 'fixture-dsh-kernex-secret' },
          models: {
            'deepseek-flash': {
              id: 'deepseek-flash',
              name: 'deepseek-flash',
              contextWindow: 128000,
              reasoningEfforts: { low: 'low', high: 'high' }
            }
          }
        }),
        null
      )
    } finally {
      database.close()
    }
    const original = await readFile(dbPath)
    const [provider] = listCcSwitchProviders('codex', dbPath)
    expect(provider).toBeDefined()
    const route: CcSwitchRoute = {
      app: 'codex',
      providerId: provider!.id,
      model: 'fixture-model',
      effort: 'high'
    }
    client = new CcSwitchRouteWorkerClient(() => {
      const worker = spawnWorkerThread(entryPath, { name: 'tavro-foreign-sqlite-reader' })
      workers.push(worker)
      worker.on('message', (response: unknown) => responses.push(response))
      return worker
    })

    const binding = await client.bind(route, dbPath)
    expect(binding).toEqual({ route, endpointIdentity: expect.stringMatching(/^[a-f0-9]{64}$/) })
    expect(workers).toHaveLength(1)
    expect(workers[0]!.threadId).toBeGreaterThan(0)
    await expect(client.bind({ ...route, model: 'absent' }, dbPath)).resolves.toMatchObject({
      route: { ...route, model: 'absent' }
    })
    await expect(client.bind({ ...route, effort: 'unsupported' }, dbPath)).resolves.toMatchObject({
      route: { ...route, effort: 'unsupported' }
    })
    await expect(client.bind(route, join(directory, 'missing.db'))).rejects.toThrow(
      'CC Switch configuration was not found'
    )
    expect(responses).toHaveLength(4)
    expect(JSON.stringify(responses)).not.toMatch(/fixture-worker-credential|worker\.synthetic/)
    expect(await client.providers('codex', 'client', dbPath)).toEqual([provider])
    const selected = await client.selection(route, dbPath)
    expect(selected).toEqual({ name: 'Fixture provider', binding })
    const resolved = await client.provider(route, dbPath)
    expect(await client.bound(binding, dbPath)).toEqual(resolved)
    await expect(
      client.bound({ ...binding, endpointIdentity: '0'.repeat(64) }, dbPath)
    ).rejects.toThrow('changed')
    const catalogSource = await client.modelCatalogSource(route, dbPath)
    expect(catalogSource).toEqual({
      app: 'codex',
      protocol: 'responses',
      baseURL: 'https://worker.synthetic.invalid/v1',
      key: 'fixture-worker-credential',
      bearer: true,
      identity: expect.stringMatching(/^[a-f0-9]{64}$/)
    })
    await expect(client.modelCatalogSource({ ...route, app: 'claude' }, dbPath)).resolves.toEqual({
      ...catalogSource,
      app: 'claude',
      identity: expect.stringMatching(/^[a-f0-9]{64}$/)
    })
    await expect(client.modelCatalogSource(route, join(directory, 'missing.db'))).rejects.toThrow(
      'CC Switch configuration was not found'
    )
    const [dshProvider] = await client.providers('dsh', 'client', dbPath)
    expect(dshProvider).toBeDefined()
    const dshRoute: CcSwitchRoute = {
      app: 'dsh',
      providerId: dshProvider!.id,
      model: 'kernex/deepseek-flash',
      effort: 'high'
    }
    const dshBinding = await client.bind(dshRoute, dbPath)
    const dshResolved = await client.bound(dshBinding, dbPath)
    expect(dshResolved).toMatchObject({
      authentication: 'api',
      app: 'dsh',
      name: 'kernex',
      baseURL: 'http://192.168.0.103:9001',
      protocol: 'anthropic',
      apiKeyEnv: 'CC_SWITCH_DSH_KERNEX',
      dshSourceId: 'kernex',
      dshBuiltinEndpoint: false,
      dshProviderPatchModels: [
        {
          id: 'deepseek-flash',
          name: 'deepseek-flash',
          contextWindow: 128000,
          reasoningEfforts: { low: 'low', high: 'high' }
        }
      ]
    })
    expect(await client.provider(dshRoute, dbPath)).toEqual(dshResolved)
    expect(await readFile(dbPath)).toEqual(original)

    // Repeat reads hit the in-memory stamp cache without sending another worker request.
    const responsesBeforeCached = responses.length
    expect(await client.bind(route, dbPath)).toEqual(binding)
    expect(await client.bound(binding, dbPath)).toEqual(resolved)
    expect(responses).toHaveLength(responsesBeforeCached)

    // Mutating the SQLite database invalidates the cache stamp and fetches fresh rows.
    const updatedDb = new SyncDatabase(dbPath)
    try {
      updatedDb
        .prepare('UPDATE providers SET name = ? WHERE id = ? AND app_type = ?')
        .run('Updated fixture provider', 'fixture', 'codex')
    } finally {
      updatedDb.close()
    }
    const refreshedSelection = await client.selection(route, dbPath)
    expect(refreshedSelection.name).toBe('Updated fixture provider')
    expect(responses.length).toBeGreaterThan(responsesBeforeCached)

    await client.dispose()
    expect(workers.every((worker) => worker.threadId === -1)).toBe(true)
  } finally {
    try {
      await client?.dispose()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }
})
