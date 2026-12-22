import { spawnProcess } from '@tavro/process-host'
import { randomUUID } from 'node:crypto'
import { nativeExecutableResolver } from '@tavro/process-host/native-executable-resolution'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TavroShieldBlockedError } from '../shield-types'
import { attachProxy, guestBridge } from './shield-vm-proxy'
import { startHostBridge } from './shield-vm-host-bridge'
import { stopShieldVm } from './shield-vm-process'
import { hostEnv, image } from './shield-vm-runtime-probe'
import { runSandboxEgressProbe } from './shield-vm-egress-probe'

const bridgePort = 8123
// Resolver lives on the TUN address (not loopback) so DNS packets enter tun0 and sing-box hijacks them.
const resolver = '172.19.0.2'

/**
 * The agent namespace has no external interface: only the guest stdio bridge
 * at 127.0.0.1:8123 (no credentials in the container) reaches the host-side
 * forwarder, which injects the per-session Basic credential in host memory
 * and dials the managed listener. The DoH upstream is dialed through the
 * managed proxy, so sing-box needs an explicit `default_domain_resolver`;
 * without it the proxy dial resolves through this very hijacked DNS and every
 * lookup times out.
 */
export function buildTunConfig() {
  return {
    log: { level: 'warn' },
    dns: {
      servers: [
        {
          type: 'https',
          tag: 'remote',
          server: '1.1.1.1',
          path: '/dns-query',
          tls: { enabled: true, server_name: 'cloudflare-dns.com' },
          detour: 'managed'
        }
      ],
      final: 'remote'
    },
    inbounds: [
      {
        type: 'tun',
        interface_name: 'tun0',
        address: ['172.19.0.1/30', 'fdfe:dcba:9876::1/126'],
        auto_route: true,
        strict_route: true,
        stack: 'system'
      }
    ],
    outbounds: [{ type: 'http', tag: 'managed', server: '127.0.0.1', server_port: bridgePort }],
    route: {
      default_domain_resolver: 'remote',
      rules: [{ port: 53, action: 'hijack-dns' }],
      final: 'managed'
    }
  }
}

// The namespace has no external NIC. Only the stdio bridge can reach the host.
// No credential appears in argv or env: the host forwarder injects it on CONNECT.
export function buildSidecarArgs(name: string, hostname: string, resolvConf?: string) {
  const gateway = `
 const gateway=require('node:child_process').spawn('sing-box',['run','-c','stdin'],{stdio:['pipe','ignore','inherit']})
 gateway.on('exit',()=>process.exit(1))
 gateway.stdin.end(process.argv[2])
 `
  return [
    'run',
    '--rm',
    '-i',
    '--pull=never',
    '--name',
    name,
    '--hostname',
    hostname,
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--cap-add=NET_ADMIN',
    '--device=/dev/net/tun',
    '--security-opt=no-new-privileges',
    ...(resolvConf ? ['--mount', `type=bind,src=${resolvConf},dst=/etc/resolv.conf,readonly`] : []),
    '--entrypoint',
    'node',
    image,
    '-e',
    gateway + guestBridge,
    String(bridgePort),
    JSON.stringify(buildTunConfig())
  ]
}

export const agentProbe = `
const os=require('node:os'),fs=require('node:fs/promises'),dns=require('node:dns').promises
process.stdin.resume()
process.stdin.on('end',()=>process.exit())
async function probe(){
 if(os.hostname()!==process.argv[1] || dns.getServers().join()!=='${resolver}')throw Error('Unexpected network namespace')
 const mounts=await fs.readFile('/proc/self/mountinfo','utf8')
 if(!mounts.includes(' /etc/resolv.conf ro,'))throw Error('Writable DNS configuration')
 for(let i=0;i<100;i++){
  if(os.networkInterfaces().tun0){
   await dns.resolve4('api.anthropic.com')
   console.log('ready')
   return
  }
  await new Promise(resolve=>setTimeout(resolve,50))
 }
 throw Error('TUN unavailable')
}
probe().catch(error=>{console.error(error);process.exit(1)})
`

async function startContainer(host: string, args: string[], port?: number) {
  const selection = await nativeExecutableResolver.resolveAsync('docker', hostEnv)
  const child = spawnProcess(
    { program: 'docker', args: ['--host', host, ...args], env: hostEnv, stdio: 'pipe' },
    selection
  )
  try {
    if (port !== undefined) {
      if ((await attachProxy(child, port)) !== bridgePort) {
        throw new Error('Invalid gateway port')
      }
    } else {
      child.stderr.resume()
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => finish(new Error('网络检测超时')), 15000)
        const closed = () => finish(new Error('网络检测失败'))
        const ready = (data: Buffer) =>
          finish(
            data.toString().trim() === 'ready' ? undefined : new Error('Invalid agent response')
          )
        function finish(error?: Error) {
          clearTimeout(timer)
          child.off('error', finish)
          child.off('close', closed)
          child.stdout.off('data', ready)
          if (error) {
            reject(error)
          } else {
            resolve()
          }
        }
        child.once('error', finish)
        child.once('close', closed)
        child.stdout.once('data', ready)
      })
    }
    return child
  } catch (error) {
    await stopShieldVm(child)
    throw error
  }
}

export async function withSidecar<T>(
  host: string,
  name: string,
  hostname: string,
  endpoint: string,
  agentArgs: string[],
  run: () => Promise<T>,
  start = startContainer
) {
  const net = `${name}-net`
  const dnsDir = await mkdtemp(join(tmpdir(), 'tavro-shield-dns-'))
  const resolvConf = join(dnsDir, 'resolv.conf')
  await writeFile(resolvConf, `nameserver ${resolver}\noptions attempts:1 timeout:2\n`, {
    mode: 0o400
  })
  const isolatedAgentArgs = [
    ...agentArgs.slice(0, agentArgs.indexOf('--workdir')),
    '--mount',
    `type=bind,src=${resolvConf},dst=/etc/resolv.conf,readonly`,
    ...agentArgs.slice(agentArgs.indexOf('--workdir'))
  ]
  let bridge: ChildProcessWithoutNullStreams | undefined
  let child: ChildProcessWithoutNullStreams | undefined
  let agent: ChildProcessWithoutNullStreams | undefined
  try {
    try {
      const url = new URL(endpoint)
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !Number(url.port)) {
        throw new Error('Invalid managed endpoint')
      }
      const forwarder = await startHostBridge(endpoint)
      bridge = forwarder.child
      child = await start(host, buildSidecarArgs(net, hostname, resolvConf), forwarder.port)
      child.once('close', () => agent?.kill('SIGKILL'))
      agent = await start(host, isolatedAgentArgs)
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error('Gateway stopped')
      }
    } catch (error) {
      throw new TavroShieldBlockedError(
        'SHIELD_VM_UNAVAILABLE',
        error instanceof Error ? error.message : '无法启动隔离网络'
      )
    }
    return await run()
  } finally {
    try {
      try {
        if (agent) {
          await stopShieldVm(agent)
        }
      } finally {
        try {
          if (child) {
            await stopShieldVm(child)
          }
        } finally {
          try {
            if (bridge) {
              await stopShieldVm(bridge)
            }
          } finally {
            await rm(dnsDir, { recursive: true, force: true })
          }
        }
      }
    } catch {
      // Cleanup best-effort: surface only the primary outcome.
    }
  }
}

/**
 * Starts the real isolated namespace (gateway only) and probes from inside it:
 * the exec shares the gateway's network namespace, so it exercises the same
 * hijacked DNS and host-authenticated bridge a real session uses.
 */
export async function probeSandboxEgress(
  host: string,
  hostname: string,
  endpoint: string,
  target = 'api.anthropic.com'
): Promise<{ ok: boolean; reason?: string }> {
  const name = `tavro-probe-${randomUUID()}`
  const dnsDir = await mkdtemp(join(tmpdir(), 'tavro-shield-probe-'))
  const resolvConf = join(dnsDir, 'resolv.conf')
  await writeFile(resolvConf, `nameserver ${resolver}\noptions attempts:1 timeout:2\n`, {
    mode: 0o400
  })
  let bridge: ChildProcessWithoutNullStreams | undefined
  let child: ChildProcessWithoutNullStreams | undefined
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !Number(url.port)) {
      return { ok: false, reason: '受管代理服务未就绪' }
    }
    const forwarder = await startHostBridge(endpoint)
    bridge = forwarder.child
    child = await startContainer(
      host,
      buildSidecarArgs(`${name}-net`, hostname, resolvConf),
      forwarder.port
    )
    const result = await runSandboxEgressProbe(host, `${name}-net`, hostname, target)
    return result.ok
      ? { ok: true }
      : { ok: false, reason: result.reason ?? '隔离环境内无法访问 AI 服务' }
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : '隔离环境内连通性检测失败'
    }
  } finally {
    try {
      try {
        if (child) {
          await stopShieldVm(child)
        }
      } finally {
        try {
          if (bridge) {
            await stopShieldVm(bridge)
          }
        } finally {
          await rm(dnsDir, { recursive: true, force: true })
        }
      }
    } catch {
      // Cleanup best-effort: surface only the probe verdict.
    }
  }
}

export { stopShieldVm } from './shield-vm-process'
export { startHostBridge } from './shield-vm-host-bridge'
