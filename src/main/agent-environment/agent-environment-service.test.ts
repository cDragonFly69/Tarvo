import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import type { SystemEnvironmentPreferences } from '../../shared/agent-environment/agent-environment-types'
import { AgentEnvironmentCache } from './agent-environment-cache'
import type { AgentEnvironmentNetwork } from './agent-environment-network'
import { AgentEnvironmentService } from './agent-environment-service'
import type { SystemEnvironmentAdapter } from './system-environment-adapter'
import { SystemEnvironmentTransaction } from './system-environment-transaction'

const directories: string[] = []
const ORIGINAL: SystemEnvironmentPreferences = {
  timezone: 'Asia/Tokyo',
  locale: null,
  languages: null
}
const ROUTE = JSON.stringify({ geo: { kind: 'direct' }, api: { kind: 'direct' } })
const NETWORK: AgentEnvironmentNetwork = {
  egress: { ip: '203.0.113.9', country: 'US', timezone: 'America/Los_Angeles', locale: 'en-US' },
  apiStatus: 401,
  route: { kind: 'direct' },
  routeSignature: ROUTE,
  sameRoute: true
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  )
})

async function setup() {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'tavro-environment-service-'))
  directories.push(directory)
  const systemPath = join(directory, 'system.json')
  await writeFile(systemPath, JSON.stringify(ORIGINAL))
  const preferences = async (): Promise<SystemEnvironmentPreferences> =>
    JSON.parse(await readFile(systemPath, 'utf8'))
  const adapter: SystemEnvironmentAdapter = {
    async read() {
      const values = await preferences()
      return {
        platform: 'darwin',
        configurable: true,
        preferences: values,
        effectiveLocale: values.locale ?? 'ja_JP',
        effectiveLanguages: values.languages ?? ['ja-JP'],
        locationServices: 'disabled'
      }
    },
    async write(key, value) {
      await writeFile(systemPath, JSON.stringify({ ...(await preferences()), [key]: value }))
    }
  }
  let calls = 0
  let signature = ROUTE
  let network = NETWORK
  const hostIdentity = async () => 'test-host'
  const cache = new AgentEnvironmentCache(join(directory, 'reports'), hostIdentity)
  const createService = () =>
    new AgentEnvironmentService(
      adapter,
      new SystemEnvironmentTransaction({
        adapter,
        journalPath: join(directory, 'restore.json'),
        hostIdentity
      }),
      cache,
      {
        check: async () => {
          calls += 1
          return network
        },
        signature: async () => signature
      }
    )
  return {
    cache,
    createService,
    directory,
    preferences,
    calls: () => calls,
    changeNetwork: (value: AgentEnvironmentNetwork) => {
      network = value
    },
    changeRoute: () => {
      signature = 'changed'
    }
  }
}

test('reports and recovery survive service restarts without network access, even with a damaged report', async () => {
  const context = await setup()
  const checked = await context.createService().check('claude')
  expect(checked.report?.changes).toEqual([
    { key: 'timezone', before: 'Asia/Tokyo', after: 'America/Los_Angeles' },
    { key: 'locale', before: null, after: 'en_US' },
    { key: 'languages', before: null, after: ['en-US', 'ja-JP'] }
  ])
  const reopened = await context.createService().status('claude')
  expect(reopened.report?.id).toBe(checked.report?.id)
  expect(context.calls()).toBe(1)
  const applied = await context.createService().apply('claude', checked.report!.id)
  expect(applied.restore?.phase).toBe('applied')
  expect(await context.preferences()).toEqual({
    timezone: 'America/Los_Angeles',
    locale: 'en_US',
    languages: ['en-US', 'ja-JP']
  })
  expect((await context.createService().status('codex')).restore?.id).toBe(applied.restore!.id)
  await writeFile(context.cache.path('claude'), '{damaged')
  const damaged = await context.createService().status('claude')
  expect(damaged.report).toBeNull()
  expect(damaged.reportError).toBeTruthy()
  expect(damaged.restore?.id).toBe(applied.restore!.id)
  const restored = await context.createService().restore('claude', applied.restore!.id)
  expect(restored.restore).toBeNull()
  expect(await context.preferences()).toEqual(ORIGINAL)
  expect(context.calls()).toBe(1)
})

test('stale reports, changed routes and reports from another host cannot authorize system writes', async () => {
  const context = await setup()
  const checked = await context.createService().check('claude')
  await expect(context.createService().apply('claude', 'wrong-id')).rejects.toThrow('outdated')
  const cached = (await context.cache.read('claude'))!
  await context.cache.write('claude', { ...cached, report: { ...cached.report, checkedAt: 1 } })
  await expect(context.createService().apply('claude', checked.report!.id)).rejects.toThrow(
    'outdated'
  )
  await context.cache.write('claude', cached)
  context.changeRoute()
  await expect(context.createService().apply('claude', checked.report!.id)).rejects.toThrow(
    'route changed'
  )
  const otherHost = new AgentEnvironmentCache(
    join(context.directory, 'reports'),
    async () => 'other-host'
  )
  await expect(otherHost.read('claude')).rejects.toThrow('another host')
  expect(await context.preferences()).toEqual(ORIGINAL)
  expect((await context.createService().status('claude')).restore).toBeNull()
})

test('a saved lookup failure survives restart without blocking restoration of existing settings', async () => {
  const context = await setup()
  const checked = await context.createService().check('claude')
  const applied = await context.createService().apply('claude', checked.report!.id)
  context.changeNetwork({
    ...NETWORK,
    egress: null,
    egressFailure: { kind: 'http', status: 429 }
  })
  await context.createService().check('claude')
  const reopened = await context.createService().status('claude')
  expect(reopened.report?.checks.find(({ id }) => id === 'egress')?.failure).toEqual({
    kind: 'http',
    status: 429
  })
  expect(reopened.report?.changes).toEqual([])
  expect(reopened.restore?.id).toBe(applied.restore!.id)
  const restored = await context.createService().restore('claude', reopened.restore!.id)
  expect(restored.restore).toBeNull()
  expect(await context.preferences()).toEqual(ORIGINAL)
})
