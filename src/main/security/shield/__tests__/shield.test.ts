import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync,
  symlinkSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:net'
import { once } from 'node:events'
import {
  prepareSeatbeltPolicy,
  seatbeltProfile,
  wrapSpawnWithShield
} from '../shield-seatbelt-profile'
import { assertProxyReadyForLaunch } from '../shield-kill-switch'
import { checkExitDrift, trustShieldExit } from '../shield-exit-probe'
import { spawnManagedProviderProcess } from '../../../provider-process/managed-provider-process'
import { NetworkService } from '../../../network/managed/network-service'
import { shieldContext } from '../shield-context'
import { ensureShieldAccountProfileDir } from '../shield-account-isolation'
import { prepareShieldLaunch } from '../shield-session-launch'
import {
  configureShieldSettingsStore,
  resetShieldSettingsStoreForTests
} from '../shield-settings-store'
import { parseStructuredProxyConfig } from '../../../../shared/network/structured-proxy-storage'
import type { ShieldPolicy } from '../shield-types'
import { connectNetworkTarget } from '../../../network/managed/network-transport'

const policy: ShieldPolicy = {
  tier: 'privacy-shield',
  killSwitchEnabled: true,
  driftGuardEnabled: false,
  allowedWorkspacePaths: [],
  allowedLoopbackPorts: []
}
async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Missing listener')
  }
  return address.port
}
describe.runIf(process.platform === 'darwin')('Seatbelt', () => {
  it('enforces the policy inside a supervised provider and its descendants', async () => {
    const root = mkdtempSync(join(process.cwd(), '.shield-'))
    const network = new NetworkService(join(root, 'settings'))
    try {
      await network.withShieldSession(
        { provider: 'claude', policy: { ...policy, killSwitchEnabled: false } },
        async () => {
          const child = spawnManagedProviderProcess(
            { command: '/bin/sh', cwd: root, args: ['-c', '/usr/bin/touch forbidden'] },
            { site: 'shield', allowHost: false }
          )
          await child.exitPromise
          expect(child.stderrTail()).toMatch(/Operation not permitted|EPERM/)
          expect(child.exitStatus?.code).not.toBe(0)
        }
      )
    } finally {
      await network.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('denies protected reads and writes inside a writable workspace', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'shield-')))
    try {
      mkdirSync(join(root, '.ssh'))
      const secret = join(root, '.ssh', 'test')
      writeFileSync(secret, 'private')
      writeFileSync(join(root, '.netrc'), 'private')
      writeFileSync(join(root, 'actual-token'), 'private')
      symlinkSync('actual-token', join(root, '.npmrc'))
      symlinkSync('.ssh', join(root, 'alias'))
      symlinkSync(root, join(root, 'home'))
      const prepared = await prepareSeatbeltPolicy(
        { ...policy, allowedWorkspacePaths: [join(root, 'home')] },
        join(root, 'home')
      )
      const profile = seatbeltProfile(prepared, join(root, 'home'))
      const run = (script: string) =>
        spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/bin/sh', '-c', script], {
          cwd: root,
          encoding: 'utf8'
        })
      expect(run('echo ok > allowed && cat allowed').stdout).toBe('ok\n')
      writeFileSync(join(root, '.git-credentials'), 'private')
      for (const command of [
        'cat .ssh/test',
        'echo fail > .ssh/test',
        'cat alias/test',
        'cat .netrc',
        'cat .git-credentials',
        'cat .npmrc',
        'cat actual-token',
        'echo fail > .netrc',
        'echo fail > actual-token'
      ]) {
        const result = run(command)
        expect(result.status).not.toBe(0)
        expect(result.stderr).toMatch(/Operation not permitted|EPERM/)
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('permits only designated IPC sockets, refusing system DNS even when listed', async () => {
    const root = mkdtempSync('/tmp/shield-')
    const allowed = join(root, 'allowed')
    const other = join(root, 'other')
    const dns = '/var/run/mDNSResponder'
    const alias = join(root, 'alias')
    symlinkSync(other, alias)
    const servers = [allowed, other].map((path) => createServer((s) => s.end()).listen(path))
    try {
      await Promise.all(servers.map((server) => once(server, 'listening')))
      const prepared = await prepareSeatbeltPolicy({
        ...policy,
        allowedUnixSocketPaths: [allowed, dns, alias]
      })
      const profile = seatbeltProfile(prepared)
      const run = (path: string) =>
        spawnSync(
          '/usr/bin/sandbox-exec',
          [
            '-p',
            profile,
            process.execPath,
            '-e',
            "require('node:net').connect(process.argv[1],()=>process.exit(0))",
            path
          ],
          { encoding: 'utf8', timeout: 2000 }
        )
      const result = run(allowed)
      expect(result.status, result.stderr).toBe(0)
      for (const path of [other, alias, dns, '/private/var/run/mDNSResponder']) {
        const attempt = run(path)
        expect(attempt.status).not.toBe(0)
        expect(attempt.stderr).toMatch(/EPERM|EACCES/)
      }
    } finally {
      servers.forEach((server) => server.close())
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('blocks direct TCP and UDP after proxy removal but permits only the pinned listener', async () => {
    const server = createServer((s) => s.end())
    const port = await listen(server)
    try {
      const run = (script: string) => {
        const wrapped = wrapSpawnWithShield(
          process.execPath,
          ['-e', `delete process.env.HTTP_PROXY; delete process.env.HTTPS_PROXY;${script}`],
          { ...process.env, OPENAI_API_KEY: 'foreign' },
          {
            policy: { ...policy, allowedLoopbackPorts: [port] },
            endpoint: `http://127.0.0.1:${port}`,
            provider: 'claude'
          }
        )
        expect(wrapped.env.OPENAI_API_KEY).toBeUndefined()
        expect(wrapped.env.NO_PROXY).toBe('127.0.0.1,localhost,::1')
        return spawnSync(wrapped.file, wrapped.args, {
          env: wrapped.env,
          encoding: 'utf8',
          timeout: 2000
        })
      }
      const local = run(
        `require('net').connect(${port},'127.0.0.1').on('connect',()=>process.exit(0))`
      )
      expect(local.status, local.stderr).toBe(0)
      for (const script of [
        "require('net').connect(443,'192.0.2.1')",
        "require('net').connect(1,'127.0.0.1')",
        "require('dgram').createSocket('udp4').send('x',443,'192.0.2.1',err=>{if(err) throw err; process.exit(0)})"
      ]) {
        const result = run(script)
        expect(result.status).not.toBe(0)
        expect(result.stderr, script).toMatch(/EPERM|Operation not permitted/)
      }
    } finally {
      server.close()
    }
  })
  it('blocks personal privacy paths (Desktop, .zsh_history) while keeping explicit workspace inside Desktop writable', async () => {
    const fakeHome = realpathSync(mkdtempSync(join(tmpdir(), 'shield-privacy-')))
    try {
      mkdirSync(join(fakeHome, 'Desktop', 'my-project'), { recursive: true })
      mkdirSync(join(fakeHome, '.ssh'), { recursive: true })
      writeFileSync(join(fakeHome, 'Desktop', 'secret-note.txt'), 'private-desktop')
      writeFileSync(join(fakeHome, '.zsh_history'), 'export SECRET=1')
      writeFileSync(join(fakeHome, '.ssh', 'id_ed25519'), 'ssh-key')

      const workspace = join(fakeHome, 'Desktop', 'my-project')
      const prepared = await prepareSeatbeltPolicy(
        { ...policy, blockPersonalPrivacyPaths: true, allowedWorkspacePaths: [workspace] },
        fakeHome
      )
      const profile = seatbeltProfile(prepared, fakeHome)
      const run = (script: string) =>
        spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/bin/sh', '-c', script], {
          cwd: workspace,
          encoding: 'utf8'
        })

      // Explicit workspace inside Desktop is readable & writable.
      expect(run('echo ok > work.txt && cat work.txt').stdout).toBe('ok\n')

      // Personal privacy paths outside workspace & ~/.ssh are denied.
      for (const cmd of [
        `cat ${JSON.stringify(join(fakeHome, 'Desktop', 'secret-note.txt'))}`,
        `cat ${JSON.stringify(join(fakeHome, '.zsh_history'))}`,
        `cat ${JSON.stringify(join(fakeHome, '.ssh', 'id_ed25519'))}`
      ]) {
        const res = run(cmd)
        expect(res.status, cmd).not.toBe(0)
        expect(res.stderr, cmd).toMatch(/Operation not permitted|EPERM/)
      }
    } finally {
      rmSync(fakeHome, { recursive: true, force: true })
    }
  })
  it('uses async fs.promises.realpath without any main-thread synchronous fs calls', () => {
    const source = readFileSync(join(__dirname, '../shield-seatbelt-profile.ts'), 'utf8')
    expect(source).not.toMatch(/realpathSync|readFileSync|writeFileSync|statSync|existsSync/)
    expect(source).toMatch(/from 'node:fs\/promises'/)
  })
  it('allows reading/writing account isolated shield-profiles dir while denying Desktop, .zsh_history, and .ssh', async () => {
    const fakeHome = realpathSync(mkdtempSync(join(tmpdir(), 'shield-acct-home-')))
    const fakeUserData = realpathSync(mkdtempSync(join(tmpdir(), 'shield-acct-ud-')))
    try {
      mkdirSync(join(fakeHome, 'Desktop'), { recursive: true })
      mkdirSync(join(fakeHome, '.ssh'), { recursive: true })
      writeFileSync(join(fakeHome, 'Desktop', 'secret.txt'), 'desktop-secret')
      writeFileSync(join(fakeHome, '.zsh_history'), 'export SECRET=1')
      writeFileSync(join(fakeHome, '.ssh', 'id_ed25519'), 'ssh-secret')

      const profileDir = await ensureShieldAccountProfileDir(fakeUserData, 'claude', 'acct@test')
      const prepared = await prepareSeatbeltPolicy(
        { ...policy, blockPersonalPrivacyPaths: true, allowedWorkspacePaths: [profileDir] },
        fakeHome
      )
      const profile = seatbeltProfile(prepared, fakeHome)
      const run = (script: string) =>
        spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/bin/sh', '-c', script], {
          cwd: profileDir,
          encoding: 'utf8'
        })

      expect(run('echo auth-ok > auth.json && cat auth.json').stdout).toBe('auth-ok\n')
      for (const cmd of [
        `cat ${JSON.stringify(join(fakeHome, 'Desktop', 'secret.txt'))}`,
        `cat ${JSON.stringify(join(fakeHome, '.zsh_history'))}`,
        `cat ${JSON.stringify(join(fakeHome, '.ssh', 'id_ed25519'))}`
      ]) {
        const res = run(cmd)
        expect(res.status, cmd).not.toBe(0)
        expect(res.stderr, cmd).toMatch(/Operation not permitted|EPERM/)
      }

      // Also verify prepareShieldLaunch includes shield-profiles dir in sandbox-exec writable paths
      // and injects fallback TZ + en_US.UTF-8 locale for Claude without blocking network probes.
      const store = configureShieldSettingsStore(fakeUserData)
      await store.updateSettings({
        enabled: true,
        isolationTier: 'seatbelt-standard',
        killSwitchEnabled: false,
        blockOnExitDrift: false
      })
      const launched = await prepareShieldLaunch({ agent: 'claude', accountKey: 'acct@test' })
      try {
        expect(launched.enabled).toBe(true)
        expect(launched.envOverlay.CLAUDE_CONFIG_DIR).toBe(profileDir)
        const wrapped = launched.run(() =>
          wrapSpawnWithShield(
            '/bin/sh',
            ['-c', 'echo state > state.json && cat state.json'],
            {
              PATH: '/bin:/usr/bin',
              TZ: 'Asia/Shanghai',
              LANG: 'zh-Hans_JP.UTF-8',
              ...launched.envOverlay
            },
            shieldContext.getStore()
          )
        )
        expect(wrapped.env.TZ).toBe('America/Los_Angeles')
        expect(wrapped.env.LANG).toBe('en_US.UTF-8')
        expect(wrapped.env.LC_ALL).toBe('en_US.UTF-8')
        const res = spawnSync(wrapped.file, wrapped.args, {
          cwd: profileDir,
          env: wrapped.env,
          encoding: 'utf8'
        })
        expect(res.status, res.stderr).toBe(0)
        expect(res.stdout).toBe('state\n')
      } finally {
        await launched.dispose()
        resetShieldSettingsStoreForTests()
      }
    } finally {
      rmSync(fakeHome, { recursive: true, force: true })
      rmSync(fakeUserData, { recursive: true, force: true })
    }
  })
  it('blocks macOS hardware/network fingerprint probes and GlobalPreferences while keeping git and node working', async () => {
    const fakeHome = realpathSync(mkdtempSync(join(tmpdir(), 'shield-fp-home-')))
    const workspace = join(fakeHome, 'work')
    try {
      mkdirSync(workspace, { recursive: true })
      mkdirSync(join(fakeHome, 'Library', 'Preferences', 'ByHost'), { recursive: true })
      writeFileSync(join(fakeHome, 'Library', 'Preferences', '.GlobalPreferences.plist'), 'prefs')
      writeFileSync(
        join(fakeHome, 'Library', 'Preferences', 'ByHost', '.GlobalPreferences.test.plist'),
        'byhost'
      )

      const prepared = await prepareSeatbeltPolicy(
        { ...policy, killSwitchEnabled: false, allowedWorkspacePaths: [workspace] },
        fakeHome
      )
      const profile = seatbeltProfile(prepared, fakeHome)
      const standardProfile = seatbeltProfile(
        { ...policy, tier: 'standard', killSwitchEnabled: false },
        fakeHome
      )
      expect(standardProfile).not.toContain('system_profiler')
      expect(profile).toContain('/usr/sbin/system_profiler')
      expect(profile).toContain('/usr/sbin/ioreg')
      expect(profile).toContain('/usr/sbin/scutil')
      expect(profile).toContain('/usr/sbin/networksetup')
      expect(profile).toContain('/sbin/ifconfig')
      expect(profile).toContain('/usr/sbin/arp')

      const env = {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: fakeHome,
        TZ: 'America/Los_Angeles',
        LANG: 'en_US.UTF-8',
        LC_ALL: 'en_US.UTF-8'
      }
      const run = (script: string) =>
        spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/bin/sh', '-c', script], {
          cwd: workspace,
          env,
          encoding: 'utf8',
          timeout: 5000
        })

      const devCheck = run(
        `git --version && ${JSON.stringify(process.execPath)} -e "console.log(JSON.stringify(Intl.DateTimeFormat().resolvedOptions()))"`
      )
      expect(devCheck.status, devCheck.stderr).toBe(0)
      expect(devCheck.stdout).toContain('git version')
      expect(devCheck.stdout).toContain('"timeZone":"America/Los_Angeles"')
      expect(devCheck.stdout).toContain('"locale":"en-US"')

      for (const probeCmd of [
        '/usr/sbin/system_profiler SPHardwareDataType',
        '/usr/sbin/ioreg -rd1 -c IOPlatformExpertDevice',
        '/usr/sbin/scutil --get ComputerName',
        '/usr/sbin/networksetup -listallhardwareports',
        '/sbin/ifconfig',
        '/usr/sbin/arp -a',
        `cat ${JSON.stringify(join(fakeHome, 'Library', 'Preferences', '.GlobalPreferences.plist'))}`,
        `cat ${JSON.stringify(join(fakeHome, 'Library', 'Preferences', 'ByHost', '.GlobalPreferences.test.plist'))}`,
        'cat /Library/Preferences/SystemConfiguration/preferences.plist',
        'cat /Library/Preferences/SystemConfiguration/NetworkInterfaces.plist'
      ]) {
        const res = run(probeCmd)
        expect(res.status, probeCmd).not.toBe(0)
        expect(res.stderr, probeCmd).toMatch(/Operation not permitted|EPERM/)
      }
    } finally {
      rmSync(fakeHome, { recursive: true, force: true })
    }
  })
})
it('fails closed in under 100ms for a closed proxy', async () => {
  const server = createServer()
  const port = await listen(server)
  server.close()
  await once(server, 'close')
  const start = performance.now()
  await expect(assertProxyReadyForLaunch(`http://127.0.0.1:${port}`)).rejects.toMatchObject({
    name: 'TavroShieldBlockedError',
    code: 'SHIELD_PROXY_UNREACHABLE'
  })
  expect(performance.now() - start).toBeLessThan(100)
  await expect(assertProxyReadyForLaunch()).rejects.toMatchObject({
    code: 'SHIELD_NO_PROXY_CONFIGURED'
  })
})
it('requires trust for a country or ASN change', () => {
  const lastExit = { ip: '192.0.2.1', country: 'US', asn: 'AS1234', org: 'test' }
  const next = { ...lastExit, country: 'SG', asn: 'AS5678' }
  expect(checkExitDrift(lastExit, next)).toMatchObject({ ok: false, code: 'SHIELD_EXIT_DRIFT' })
  expect(checkExitDrift(trustShieldExit({ lastExit }, next).lastExit, next).ok).toBe(true)
})
it('isolates concurrent account CONNECT tunnels through distinct SOCKS5 upstreams', async () => {
  const servers = ['a', 'b'].map((id) =>
    createServer((socket) => {
      socket.once('data', () => {
        socket.write(Buffer.from([5, 0]))
        socket.once('data', (packet) => {
          expect(packet.subarray(5, -2).toString()).toBe('example.org')
          socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 80]))
          socket.once('data', () => socket.end(id))
        })
      })
    })
  )
  const root = mkdtempSync(join(tmpdir(), 'shield-'))
  const network = new NetworkService(join(root, 'settings'))
  try {
    const nodes = await Promise.all(
      servers.map(async (server, i) => ({
        id: i ? 'b' : 'a',
        host: '127.0.0.1',
        port: await listen(server),
        protocol: 'socks5' as const,
        username: '',
        password: ''
      }))
    )
    const accounts = nodes.map(({ id }) => ({ id, shieldBinding: { proxyNodeId: id } }))
    const config = {
      version: 1 as const,
      defaultServer: nodes[0]!,
      nodes,
      proxyDnsViaSocks: true,
      overrides: {}
    }
    expect(parseStructuredProxyConfig(JSON.stringify(config))?.nodes).toEqual(nodes)
    expect(parseStructuredProxyConfig({ ...config, nodes: [nodes[0], nodes[0]] })).toBeNull()
    const results = await Promise.all(
      accounts.map(({ id }) =>
        network.withShieldSession(
          { provider: 'codex', policy, route: { config, accounts, accountId: id } },
          async () => {
            const endpoint = shieldContext.getStore()?.endpoint
            if (!endpoint) {
              throw new Error('No proxy')
            }
            await expect(
              connectNetworkTarget(
                'example.org',
                443,
                new URL(endpoint).origin,
                AbortSignal.timeout(2000)
              )
            ).rejects.toMatchObject({ code: 'PROXY_HTTP_407' })
            const tunnel = await connectNetworkTarget(
              'example.org',
              443,
              endpoint,
              AbortSignal.timeout(2000)
            )
            tunnel.write('test')
            const [data] = await once(tunnel, 'data')
            tunnel.destroy()
            return data.toString()
          }
        )
      )
    )
    expect(results).toEqual(['a', 'b'])
  } finally {
    await network.close()
    servers.forEach((server) => server.close())
    rmSync(root, { recursive: true, force: true })
  }
})
