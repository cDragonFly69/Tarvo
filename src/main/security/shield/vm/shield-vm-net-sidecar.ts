import { spawnProcess } from '@tavro/process-host'
import { nativeExecutableResolver } from '@tavro/process-host/native-executable-resolution'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TavroShieldBlockedError } from '../shield-types'
import { attachProxy, guestBridge } from './shield-vm-proxy'
import { hostEnv, image } from './shield-vm-runtime-probe'

const bridgePort = 8123
const resolver = '127.0.0.1'
export function buildTunConfig() {
  return {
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
    route: { rules: [{ port: 53, action: 'hijack-dns' }], final: 'managed' }
  }
}

// The namespace has no external NIC. Only the stdio bridge can reach the host.
export function buildSidecarArgs(name: string, hostname: string) {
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
    '--entrypoint',
    'node',
    image,
    '-e',
    gateway + guestBridge,
    String(bridgePort),
    JSON.stringify(buildTunConfig())
  ]
}

export async function stopShieldVm(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) {
    return
  }
  const closed = once(child, 'close')
  const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
  child.stdin.end()
  try {
    await closed
  } finally {
    clearTimeout(timer)
  }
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
 await dns.resolve4('cloudflare.com')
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
  let child: ChildProcessWithoutNullStreams | undefined
  let agent: ChildProcessWithoutNullStreams | undefined
  try {
    try {
      const url = new URL(endpoint)
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !Number(url.port)) {
        throw new Error('Invalid managed endpoint')
      }
      child = await start(host, buildSidecarArgs(net, hostname), Number(url.port))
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
      if (agent) {
        await stopShieldVm(agent)
      }
    } finally {
      try {
        if (child) {
          await stopShieldVm(child)
        }
      } finally {
        await rm(dnsDir, { recursive: true, force: true })
      }
    }
  }
}
