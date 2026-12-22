import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildSidecarArgs, buildTunConfig, withSidecar } from '../vm/shield-vm-net-sidecar'
import { buildVmRunArgs } from '../vm/shield-vm-orchestrator'
import { TavroShieldBlockedError } from '../shield-types'

it('routes DNS and all egress through the isolated managed gateway', () => {
  const config = buildTunConfig()
  expect(config.outbounds).toEqual([
    { type: 'http', tag: 'managed', server: '127.0.0.1', server_port: 8123 }
  ])
  expect(config.dns.servers).toMatchObject([{ type: 'https', detour: 'managed' }])
  expect(config.route).toEqual({ rules: [{ port: 53, action: 'hijack-dns' }], final: 'managed' })
  expect(buildSidecarArgs('test-net', 'dev-abc123')).toEqual(
    expect.arrayContaining(['--network=none', '--cap-add=NET_ADMIN', '--device=/dev/net/tun'])
  )
})
it('shares only the network and exposes no host paths or proxy environment to the agent', async () => {
  const profile = await mkdtemp(join(process.cwd(), 'shield-test-'))
  try {
    const { args } = await buildVmRunArgs(
      [join(process.cwd(), 'src')],
      profile,
      'Asia/Tokyo',
      'test'
    )
    expect(args).toEqual(
      expect.arrayContaining([
        '--network=container:test-net',
        '--read-only',
        '--cap-drop=ALL',
        'TZ=Asia/Tokyo',
        'LANG=en_US.UTF-8',
        'LC_ALL=en_US.UTF-8',
        '/workspace',
        'HOME=/shield-profile'
      ])
    )
    expect(args.filter((v) => !v.startsWith('type=bind')).join(' ')).not.toMatch(
      /_proxy|\/Users\/|cap-add/i
    )
    for (const dst of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      expect(args).toContain(`type=bind,src=${profile}/machine-id,dst=${dst},readonly`)
    }
  } finally {
    await rm(profile, { recursive: true })
  }
})
it('blocks before executing the agent on gateway failure', async () => {
  await expect(
    withSidecar(
      'unix:///local',
      'agent',
      'dev-abc123',
      'http://127.0.0.1:1234',
      [],
      async () => true,
      async () => {
        throw new Error('gateway unavailable')
      }
    )
  ).rejects.toBeInstanceOf(TavroShieldBlockedError)
})
