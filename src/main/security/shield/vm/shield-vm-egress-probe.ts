import { runProcess } from '@tavro/process-host'
import { createServer } from 'node:http'
import type { Socket } from 'node:net'
import { randomBytes } from 'node:crypto'
import { hostEnv } from './shield-vm-runtime-probe'
import { connectNetworkTarget } from '../../../network/managed/network-transport'

export type ShieldVmEgressResult = {
  ok: boolean
  dns: boolean
  https: boolean
  reason?: string
}

/**
 * Probes the sandbox from inside the shared agent namespace: DNS goes through
 * the TUN hijack and the TLS connection goes through the authenticated bridge.
 * A host-side proxy check cannot see either leg, so a broken bridge or a
 * hijacked resolver leaves the host check green while the sandbox is offline.
 */
export const egressProbe = `
const os=require('node:os'),dns=require('node:dns').promises,https=require('node:https'),fs=require('node:fs/promises')
;(async()=>{
 const result={ok:false,dns:false,https:false}
 try{
  if(os.hostname()!==process.argv[1])throw Error('namespace mismatch')
  const mounts=await fs.readFile('/proc/self/mountinfo','utf8')
  if(!mounts.includes(' /etc/resolv.conf ro,'))throw Error('resolver not read-only')
  if(!os.networkInterfaces().tun0)throw Error('gateway interface missing')
  const resolved=await dns.resolve4(process.argv[2])
  result.dns=resolved.length>0
  await new Promise((resolve)=>{
   const request=https.get('https://'+process.argv[2]+'/',{timeout:10000},(response)=>{
    result.https=true;response.resume();resolve()
   })
   request.on('error',(error)=>{result.reason=error.code||error.message;resolve()})
   request.on('timeout',()=>{result.reason='timeout';request.destroy();resolve()})
  })
 }catch(error){result.reason=error.code||error.message}
 result.ok=result.dns&&result.https
 console.log(JSON.stringify(result))
 process.exit(0)
})()
`

export async function runSandboxEgressProbe(
  host: string,
  container: string,
  hostname: string,
  target = 'api.anthropic.com'
): Promise<ShieldVmEgressResult> {
  const result = await runProcess({
    program: 'docker',
    args: ['--host', host, 'exec', container, 'node', '-e', egressProbe, hostname, target],
    env: hostEnv,
    timeoutMs: 20000,
    killOnOutputLimit: true
  }).catch(() => null)
  if (!result || result.code !== 0 || result.timedOut) {
    return { ok: false, dns: false, https: false, reason: '隔离环境内连通性检测未能完成' }
  }
  try {
    const last = result.stdout.trim().split('\n').at(-1) ?? ''
    const parsed = JSON.parse(last) as Partial<ShieldVmEgressResult>
    const dns = parsed.dns === true
    const https = parsed.https === true
    return {
      ok: dns && https,
      dns,
      https,
      ...(dns && https
        ? {}
        : {
            reason: typeof parsed.reason === 'string' ? parsed.reason : '隔离环境内无法访问 AI 服务'
          })
    }
  } catch {
    return { ok: false, dns: false, https: false, reason: '隔离环境内连通性检测结果无效' }
  }
}

const proxyAuthenticate = 'Proxy-Authenticate: Basic realm="Tavro Shield Probe"'

/**
 * Mirrors the per-session authenticated listener a real launch opens: Basic
 * auth on every CONNECT, then an upstream CONNECT through the managed proxy.
 * Returns the credentialed URL the sidecar gateway must present.
 */
export async function withProbeProxyListener<T>(
  upstream: string,
  run: (endpoint: string) => Promise<T>
): Promise<T> {
  const username = 'tavro-probe'
  const password = randomBytes(24).toString('base64url')
  const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
  const server = createServer((_request, response) => response.writeHead(405).end())
  server.on('connect', (request, socket: Socket, head) => {
    const presented = request.headers['proxy-authorization']
    if (presented !== authorization) {
      socket.end(`HTTP/1.1 407 Proxy Authentication Required\r\n${proxyAuthenticate}\r\n\r\n`)
      return
    }
    const match = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(request.url ?? '')
    if (!match) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
      return
    }
    const controller = new AbortController()
    connectNetworkTarget(match[1]!, Number(match[2]), upstream, controller.signal)
      .then((tunnel) => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) {
          tunnel.write(head)
        }
        socket.pipe(tunnel)
        tunnel.pipe(socket)
        const close = () => {
          controller.abort()
          socket.destroy()
          tunnel.destroy()
        }
        socket.once('close', close)
        tunnel.once('close', close)
        tunnel.once('error', close)
      })
      .catch(() => socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('缺少隔离检测端口')
    }
    return await run(`http://${username}:${password}@127.0.0.1:${address.port}`)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
