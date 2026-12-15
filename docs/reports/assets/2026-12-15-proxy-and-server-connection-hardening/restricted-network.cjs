// macOS only. Node uses sandbox-exec. Electron uses the strict resolver rules.
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, readFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { EventEmitter, once } = require('node:events')
const { parse } = require('yaml')
const electron = process.versions.electron ? require('electron') : null
const localUpdate = process.argv.includes('--local-updater')
const artifact = Buffer.alloc(1024 * 1024, 0x5a)
const upstream = createServer()
const dir = mkdtempSync(join(tmpdir(), 'tavro-route-'))
if (electron) {
  electron.app.dock.hide()
  electron.app.setPath('userData', dir)
  electron.app.commandLine.appendSwitch('disable-background-networking')
}
require('tsx/cjs')
const {
  detectSystemHttpProxy
} = require('../../../../src/main/network/managed/system-proxy-probe.ts')
const { NetworkService } = require('../../../../src/main/network/managed/network-service.ts')
const {
  configureManagedNetworkDesktop,
  getManagedNetwork
} = require('../../../../src/main/network/managed/network-desktop.ts')
const {
  runAgentCliUpdater
} = require('../../../../src/main/agent-cli-update/agent-cli-updater-process.ts')
const {
  nonInteractiveGitEnv
} = require('../../../../src/main/git/command-runner/git-environment/git-process-env.ts')
const { runProcess } = require('@tavro/process-host')
const base = {
  HOME: dir,
  PATH: process.env.PATH,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  npm_config_cache: join(dir, 'cache'),
  npm_config_userconfig: '/dev/null',
  npm_config_registry: 'https://registry.npmjs.org/'
}
async function command(program, args, env) {
  return runProcess({ program, args, env, cwd: dir, timeoutMs: 20000, maxOutputBytes: 8192 })
}
async function clients() {
  const args = ['ls-remote', 'https://github.com/octocat/Hello-World.git', 'HEAD']
  const direct = await command('git', args, base)
  assert.notEqual(direct.code, 0)
  const git = await command('git', args, nonInteractiveGitEnv(base))
  assert.equal(git.code, 0, git.stderr)
  assert.match(git.stdout, /^[a-f0-9]{40}\s+HEAD/)
  console.log('GitHub direct blocked, Git HEAD via executor verified')
  const small = process.argv.includes('--small-cli')
  const pkg = small ? 'prettier' : '@openai/codex'
  const binary = small ? 'prettier' : 'codex'
  const versions = []
  for (const tag of [small ? '3.4.0' : '0.156.0', 'latest']) {
    const startedAt = Date.now()
    const install = await runAgentCliUpdater({
      program: 'npm',
      args: [
        'install',
        '--prefix',
        dir,
        '-g',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--fetch-retries=1',
        `${pkg}@${tag}`
      ],
      env: base,
      cwd: dir
    })
    const received = getManagedNetwork()
      .snapshot()
      .entries.filter((entry) => entry.source === 'executor' && entry.startedAt >= startedAt)
      .reduce((sum, entry) => sum + entry.bytesReceived, 0)
    console.log(pkg, tag, 'elapsed ms', Date.now() - startedAt, 'received bytes', received)
    assert.equal(install.code, 0, install.stoppedBecause || install.stderr.slice(-500))
    const version = await command(join(dir, 'bin', binary), ['--version'], base)
    assert.equal(version.code, 0, version.stderr)
    versions.push(version.stdout.trim())
    console.log(versions.at(-1))
  }
  assert.notEqual(versions[0], versions[1])
}
async function startLocalFeed() {
  assert.ok(electron, '--local-updater needs Electron')
  const origin = createServer((request, response) => {
    if (request.url === '/latest') {
      response.writeHead(302, { location: 'http://updates.test/fixture.bin' }).end()
    } else if (request.url === '/fixture.bin') {
      response.writeHead(200, { 'content-length': artifact.length }).end(artifact)
    } else {
      response.writeHead(404).end()
    }
  })
  upstream.on('connect', (request, socket) => {
    if (request.url !== 'updates.test:80') {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    origin.emit('connection', socket)
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  return `http://127.0.0.1:${upstream.address().port}`
}
async function checkLocalDownload() {
  const executorPath = require.resolve('electron-updater/out/electronHttpExecutor')
  const { ElectronHttpExecutor } = require(executorPath)
  const { CancellationToken } =
    require('node:module').createRequire(executorPath)('builder-util-runtime')
  const executor = new ElectronHttpExecutor()
  const download = (filename, sha512) =>
    executor.download(new URL('http://updates.test/latest'), join(dir, filename), {
      sha512,
      cancellationToken: new CancellationToken()
    })
  const hash = createHash('sha512').update(artifact).digest('base64')
  const destination = await download('valid.bin', hash)
  assert.deepEqual(readFileSync(destination), artifact)
  await assert.rejects(download('invalid.bin', Buffer.alloc(64).toString('base64')), {
    code: 'ERR_CHECKSUM_MISMATCH'
  })
  console.log(
    'Updater redirect, full download, SHA-512 accepted and mismatch rejected',
    artifact.length
  )
}
async function updates() {
  const {
    applyProxyToElectronUpdaterSession
  } = require('../../../../src/main/updater/lifecycle/electron-updater-proxy-session.ts')
  const session = electron.session.fromPartition('electron-updater', { cache: false })
  const direct = electron.session.fromPartition('direct-check', { cache: false })
  await direct.setProxy({ mode: 'direct' })
  await assert.rejects(
    direct.fetch(localUpdate ? 'http://updates.test/latest' : 'https://github.com/', {
      signal: AbortSignal.timeout(8000)
    }),
    /ERR_NAME_NOT_RESOLVED/
  )
  console.log('Electron direct DNS blocked')
  await applyProxyToElectronUpdaterSession({})
  if (localUpdate) {
    await checkLocalDownload()
    await session.closeAllConnections()
    return
  }
  const feed = 'https://github.com/cDragonFly69/Tarvo/releases/latest/download/'
  assert.match(await session.resolveProxy(feed), /^PROXY 127\.0\.0\.1:/)
  const fetchFile = (path) =>
    session.fetch(feed + path, { signal: AbortSignal.timeout(720000), cache: 'no-store' })
  const mac = await fetchFile('latest-mac.yml')
  console.log('latest-mac.yml', mac.status)
  await mac.body?.cancel()
  const win = await fetchFile('latest.yml')
  assert.equal(win.status, 200)
  const manifest = parse(await win.text())
  assert.match(manifest.path, /^[\w.-]+\.exe$/)
  const size = manifest.files.find((file) => file.url === manifest.path).size
  const index = await fetchFile(`${manifest.path}.blockmap`)
  assert.equal(index.status, 200)
  const indexBytes = (await index.arrayBuffer()).byteLength
  assert.ok(indexBytes > 0)
  const response = await session.fetch(feed + manifest.path, {
    headers: { Range: 'bytes=0-65535' },
    signal: AbortSignal.timeout(40000),
    cache: 'no-store'
  })
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('content-range'), `bytes 0-65535/${size}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(bytes.length, 65536)
  assert.equal(bytes.toString('ascii', 0, 2), 'MZ')
  console.log(
    'Windows',
    manifest.version,
    'index bytes',
    indexBytes,
    'bytes',
    size,
    'first 64 KiB SHA-256',
    createHash('sha256').update(bytes).digest('hex')
  )
  await session.closeAllConnections()
}
async function main() {
  const proxyUrl = localUpdate ? await startLocalFeed() : await detectSystemHttpProxy()
  assert.ok(proxyUrl?.startsWith('http://127.0.0.1:'), 'Expected a loopback system proxy')
  const store = new NetworkService(join(dir, 'managed-network-settings.json'))
  await store.saveSettings({
    revision: 0,
    settings: {
      strictProxy: true,
      proxyUrl,
      blockedHosts: [],
      claudeProxy: { mode: 'proxy', url: proxyUrl }
    }
  })
  await store.close()
  configureManagedNetworkDesktop(
    electron?.app ?? Object.assign(new EventEmitter(), { commandLine: { appendSwitch() {} } }),
    dir
  )
  if (electron) {
    await electron.app.whenReady()
  }
  const network = getManagedNetwork()
  try {
    await network.start()
    await (electron ? updates() : clients())
    const hosts = [
      ...new Set(
        network
          .snapshot()
          .entries.filter((e) => e.route === 'proxy')
          .map((e) => e.host)
      )
    ]
    if (localUpdate) {
      assert.deepEqual(hosts, ['updates.test'])
    } else {
      assert.ok(hosts.includes('github.com'))
      assert.ok(
        hosts.includes(electron ? 'release-assets.githubusercontent.com' : 'registry.npmjs.org')
      )
    }
    console.log(hosts)
  } finally {
    await network.close()
  }
}
main()
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => {
    if (upstream.listening) {
      upstream.close()
    }
    rmSync(dir, { recursive: true, force: true })
    if (electron) {
      electron.app.exit(process.exitCode ?? 0)
    }
  })
