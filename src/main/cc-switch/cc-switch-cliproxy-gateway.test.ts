import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  antigravityGatewayPrefix,
  buildCliProxyGatewayConfigYaml,
  syncAntigravityAuthFiles,
  withLoopbackNoProxy
} from './cc-switch-cliproxy-auth-sync'

const tempDirs: string[] = []

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('cc-switch-cliproxy-auth-sync', () => {
  it('syncs antigravity auth files, preserves cached project_id, and prunes removed accounts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-cliproxy-test-'))
    tempDirs.push(dir)
    const firstPrefix = antigravityGatewayPrefix('acc-1')
    await writeFile(
      join(dir, `antigravity-${firstPrefix}.json`),
      JSON.stringify({
        type: 'antigravity',
        email: 'a@example.com',
        access_token: 'old-token',
        refresh_token: 'ref-1',
        project_id: 'gcp-proj-123',
        prefix: firstPrefix
      })
    )
    await writeFile(join(dir, 'antigravity-agy-stale0000000.json'), '{}')

    const prefixes = await syncAntigravityAuthFiles(
      dir,
      [{ id: 'acc-1', email: 'a@example.com', accessToken: 'new-token', refreshToken: 'ref-1' }],
      1796780000000
    )

    expect(prefixes.get('acc-1')).toBe(firstPrefix)
    const files = await readdir(dir)
    expect(files).toEqual([`antigravity-${firstPrefix}.json`])
    const written: unknown = JSON.parse(
      await readFile(join(dir, `antigravity-${firstPrefix}.json`), 'utf8')
    )
    expect(written).toMatchObject({
      type: 'antigravity',
      prefix: firstPrefix,
      access_token: 'new-token',
      refresh_token: 'ref-1',
      project_id: 'gcp-proj-123'
    })
  })

  it('builds valid loopback config yaml and ensures NO_PROXY excludes localhost', () => {
    const yaml = buildCliProxyGatewayConfigYaml({
      port: 18317,
      authDir: '/tmp/auths',
      apiKey: 'secret-key',
      proxyUrl: 'http://127.0.0.1:7890'
    })
    expect(yaml).toContain('host: "127.0.0.1"')
    expect(yaml).toContain('port: 18317')
    expect(yaml).toContain('proxy-url: "http://127.0.0.1:7890"')
    const env = withLoopbackNoProxy({ NO_PROXY: 'internal.corp' })
    expect(env.NO_PROXY).toBe('internal.corp,127.0.0.1,localhost')
    expect(env.no_proxy).toBe('internal.corp,127.0.0.1,localhost')

    const merged = withLoopbackNoProxy({
      NO_PROXY: 'a.local; b.local\nc.local',
      no_proxy: 'b.local,d.local;127.0.0.1'
    })
    expect(merged.NO_PROXY).toBe('a.local,b.local,c.local,d.local,127.0.0.1,localhost')
    expect(merged.no_proxy).toBe('a.local,b.local,c.local,d.local,127.0.0.1,localhost')
  })
})
