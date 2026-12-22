import { runProcess } from '@tavro/process-host'
import { createServer } from 'node:http'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { randomBytes } from 'node:crypto'
import { hostEnv } from './shield-vm-runtime-probe'
import { connectNetworkTarget } from '../../../network/managed/network-transport'

export type ShieldVmEgressResult = {
  ok: boolean
  dns: boolean
  https: boolean
  reason?: string
}

/** How long the in-sandbox probe waits for `tun0` to appear after boot. */
export const EGRESS_TUN_READY_TIMEOUT_MS = 8000
export const EGRESS_TUN_READY_INTERVAL_MS = 100

/**
 * Probes the sandbox from inside the shared agent namespace: DNS goes through
 * the TUN hijack and the TLS connection goes through the authenticated bridge.
 * A host-side proxy check cannot see either leg, so a broken bridge or a
 * hijacked resolver leaves the host check green while the sandbox is offline.
 *
 * `tun0` appears shortly after sing-box starts; the probe polls for it (short
 * interval, bounded total wait) before going offline, so a fresh sidecar does
 * not fail its first health check by race.
 */
export const egressProbe = `
const os=require('node:os'),dns=require('node:dns').promises,https=require('node:https'),fs=require('node:fs/promises')
;(async()=>{
 const result={ok:false,dns:false,https:false}
 try{
  if(os.hostname()!==process.argv[1])throw Error('namespace mismatch')
  const mounts=await fs.readFile('/proc/self/mountinfo','utf8')
  if(!mounts.includes(' /etc/resolv.conf ro,'))throw Error('resolver not read-only')
  const deadline=Date.now()+${EGRESS_TUN_READY_TIMEOUT_MS}
  for(;;){
   if(os.networkInterfaces().tun0)break
   if(Date.now()>=deadline)throw Error('gateway interface missing')
   await new Promise(r=>setTimeout(r,${EGRESS_TUN_READY_INTERVAL_MS}))
  }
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
 *
 * Every socket created here (accepted, tunnel, error path) is tracked and
 * destroyed in `finally`; a socket `error` never escapes as an uncaught
 * exception, and the listener closes even if a tunnel aborts mid-handshake.
 */
export async function withProbeProxyListener<T>(
  upstream: string,
  run: (endpoint: string) => Promise<T>
): Promise<T> {
  const username = 'tavro-probe'
  const password = randomBytes(24).toString('base64url')
  const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
  const sockets = new Set<Socket>()
  const tunnels = new Set<Duplex>()
  const pending = new Set<AbortController>()
  const server = createServer((_request, response) => response.writeHead(405).end())
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
  })
  server.on('connect', (request, socket: Socket, head) => {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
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
    pending.add(controller)
    let settled = false
    const cleanup = () => {
      if (settled) {
        return
      }
      settled = true
      pending.delete(controller)
      socket.destroy()
    }
    socket.once('close', () => {
      if (!settled) {
        controller.abort()
        cleanup()
      }
    })
    socket.once('error', cleanup)
    connectNetworkTarget(match[1]!, Number(match[2]), upstream, controller.signal)
      .then((tunnel) => {
        if (settled) {
          tunnel.destroy()
          return
        }
        tunnels.add(tunnel)
        tunnel.once('close', () => {
          tunnels.delete(tunnel)
          cleanup()
        })
        tunnel.on('error', cleanup)
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) {
          tunnel.write(head)
        }
        socket.pipe(tunnel)
        tunnel.pipe(socket)
      })
      .catch(() => {
        if (!settled) {
          socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
          cleanup()
        }
      })
  })
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error)
    server.once('error', onError)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError)
      resolve()
    })
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('缺少隔离检测端口')
    }
    return await run(`http://${username}:${password}@127.0.0.1:${address.port}`)
  } finally {
    for (const controller of pending) {
      controller.abort()
    }
    pending.clear()
    for (const tunnel of tunnels) {
      tunnel.destroy()
    }
    tunnels.clear()
    for (const socket of sockets) {
      socket.destroy()
    }
    sockets.clear()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
