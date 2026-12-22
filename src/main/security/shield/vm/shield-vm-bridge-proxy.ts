import { connect, createServer, type Server, type Socket } from 'node:net'

/**
 * Host-side CONNECT credential injection. The managed listener requires the
 * per-session Basic credential, which must never appear in `docker run` argv,
 * container env, or any container process. The host-side forwarder runs in a
 * host node process: it receives the credential from its private environment,
 * adds `Proxy-Authorization` to each CONNECT, and relays to the listener.
 */
export function endpointAuthorization(endpoint: string): string {
  const url = new URL(endpoint)
  if (!url.username && !url.password) {
    throw new Error('Missing managed endpoint credential')
  }
  return `Basic ${Buffer.from(
    `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
  ).toString('base64')}`
}

export type ConnectHead = { head: Buffer; rest: Buffer }

const CONNECT_LINE = /^CONNECT\s+(\[[^\]]+\]|[^\s:]+):(\d+)\s+HTTP\/1\.[01]$/i

/**
 * Rewrites a CONNECT request head with `Proxy-Authorization` (replacing any
 * presented value) and returns the bytes after the head. Anything that is not
 * a CONNECT returns null so the caller rejects without forwarding it.
 */
export function injectConnectHead(first: Buffer, authorization: string): ConnectHead | null {
  const end = first.indexOf('\r\n\r\n')
  if (end === -1) {
    return null
  }
  const lines = first.subarray(0, end).toString('latin1').split('\r\n')
  const requestLine = lines[0] ?? ''
  if (!CONNECT_LINE.test(requestLine)) {
    return null
  }
  const headers = lines
    .slice(1)
    .filter((line) => line !== '' && !/^proxy-authorization:/i.test(line))
  headers.push(`Proxy-Authorization: ${authorization}`)
  return {
    head: Buffer.from(`${requestLine}\r\n${headers.join('\r\n')}\r\n\r\n`, 'latin1'),
    rest: first.subarray(end + 4)
  }
}

export type RelayChannel = {
  guest: Socket
  upstream: Socket
  /** Destroys both legs once; idempotent. */
  close: () => void
}

/**
 * Relays one guest socket to the managed listener. The data handler is
 * attached immediately and buffers until the CONNECT head is rewritten with
 * the injected credential; trailing bytes in the same packet (or arriving in
 * fragments) are queued upstream, never lost. Errors, closes, and the idle
 * timeout destroy both legs; no half-open guest is left behind.
 */
export function createChannel(
  guest: Socket,
  listenerPort: number,
  authorization: string,
  idleTimeoutMs: number,
  onClose: (channel: RelayChannel) => void
): RelayChannel {
  const upstream = connect(listenerPort, '127.0.0.1')
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let injected = false
  let buffered: Buffer = Buffer.alloc(0)
  const close = () => {
    if (closed) {
      return
    }
    closed = true
    clearTimeout(timer)
    guest.destroy()
    upstream.destroy()
    onClose(channel)
  }
  const channel: RelayChannel = { guest, upstream, close }
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(close, idleTimeoutMs)
  }
  arm()
  guest.on('error', close)
  guest.on('close', close)
  upstream.on('error', close)
  upstream.on('close', close)
  upstream.on('data', (chunk: Buffer) => {
    arm()
    if (!guest.write(chunk)) {
      upstream.pause()
      guest.once('drain', () => {
        if (!closed) {
          upstream.resume()
        }
      })
    }
  })
  guest.on('data', (chunk: Buffer) => {
    arm()
    if (injected) {
      if (!upstream.write(chunk)) {
        guest.pause()
        upstream.once('drain', () => {
          if (!closed) {
            guest.resume()
          }
        })
      }
      return
    }
    // Attach first, pause only for backpressure: buffering here guarantees trailing bytes survive.
    buffered = buffered.length ? Buffer.concat([buffered, chunk]) : chunk
    const parsed = injectConnectHead(buffered, authorization)
    if (!parsed) {
      if (buffered.length > 64 * 1024 || buffered.includes('\r\n\r\n')) {
        guest.end('HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n')
        close()
      }
      return
    }
    injected = true
    buffered = Buffer.alloc(0)
    upstream.setNoDelay(true)
    upstream.write(parsed.head)
    if (parsed.rest.length) {
      upstream.write(parsed.rest)
    }
  })
  return channel
}

export type HostForwarder = {
  port: number
  channels: Set<RelayChannel>
  close: () => Promise<void>
}

/**
 * Host-only TCP forwarder for probes and tests. Listens on 127.0.0.1:0 and
 * relays CONNECT with the credential given in memory. `close()` destroys every
 * channel and awaits the listener.
 */
export async function startHostForwarder(
  listenerPort: number,
  authorization: string,
  idleTimeoutMs = 60_000
): Promise<HostForwarder> {
  const channels = new Set<RelayChannel>()
  const server: Server = createServer((guest) => {
    const channel = createChannel(guest, listenerPort, authorization, idleTimeoutMs, (ended) =>
      channels.delete(ended)
    )
    channels.add(channel)
  })
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error)
    server.once('error', onError)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    throw new Error('缺少本地桥接端口')
  }
  return {
    port: address.port,
    channels,
    close: async () => {
      for (const channel of channels) {
        channel.close()
      }
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
}

/** Runs `run(port)` against a temporary host forwarder; always torn down. */
export async function withAuthorizedBridge<T>(
  upstream: string,
  run: (port: number) => Promise<T>,
  idleTimeoutMs = 30_000
): Promise<T> {
  const forwarder = await startHostForwarder(
    Number(new URL(upstream).port),
    endpointAuthorization(upstream),
    idleTimeoutMs
  )
  try {
    return await run(forwarder.port)
  } finally {
    await forwarder.close()
  }
}

/**
 * Host-side forwarder process (run with `node -e`). Environment:
 * - `TAVRO_SHIELD_BRIDGE_PORT`: managed listener port (host loopback);
 * - `TAVRO_SHIELD_BRIDGE_AUTH`: the Basic credential, read once and deleted
 *   from `process.env` before any traffic. Nothing logs it.
 *
 * Listens on 127.0.0.1:0 and prints `ready:<port>` from the listen callback.
 * Each guest connection is a plain TCP stream: the CONNECT head is rewritten
 * with the injected credential, buffered until complete so trailing bytes
 * survive, then relayed to the managed listener with error/close/idle cleanup.
 * stdin is kept flowing and its EOF tears the forwarder down, so the host
 * ending stdin (stopShieldVm) exits at once instead of waiting for SIGKILL.
 */
export const hostBridgeForwarder = `
const net=require('node:net')
const authorization=process.env.TAVRO_SHIELD_BRIDGE_AUTH||''
delete process.env.TAVRO_SHIELD_BRIDGE_AUTH
const listenerPort=Number(process.env.TAVRO_SHIELD_BRIDGE_PORT||'0')
if(!authorization||!listenerPort)process.exit(1)
const channels=new Set()
let exiting=false
function shutdown(){
 if(exiting)return
 exiting=true
 for(const channel of channels)channel.close()
 server.close()
 process.exit(0)
}
const server=net.createServer(guest=>{
 const upstream=net.connect(listenerPort,'127.0.0.1')
 let timer=null,injected=false,buffered=Buffer.alloc(0)
 function close(){clearTimeout(timer);channels.delete(channel);guest.destroy();upstream.destroy()}
 const channel={close}
 channels.add(channel)
 const arm=()=>{clearTimeout(timer);timer=setTimeout(close,60000)}
 arm()
 guest.on('error',close);guest.on('close',close)
 upstream.on('error',close);upstream.on('close',close)
 upstream.on('data',b=>{arm();if(!guest.write(b)){upstream.pause();guest.once('drain',()=>upstream.resume())}})
 upstream.once('connect',()=>{upstream.setNoDelay(true);arm()})
 guest.on('data',b=>{
  arm()
  if(injected){if(!upstream.write(b)){guest.pause();upstream.once('drain',()=>guest.resume())}return}
  buffered=Buffer.concat([buffered,b])
  const end=buffered.indexOf('\\r\\n\\r\\n')
  if(end<0){if(buffered.length>65536)close();return}
  const lines=buffered.subarray(0,end).toString('latin1').split('\\r\\n')
  if(!/^CONNECT\\s+(\\[[^\\]]+\\]|[^\\s:]+):\\d+\\s+HTTP\\/1\\.[01]$/i.test(lines[0]||'')){guest.end('HTTP/1.1 405 Method Not Allowed\\r\\nConnection: close\\r\\n\\r\\n');close();return}
  injected=true
  const rest=buffered.subarray(end+4)
  buffered=Buffer.alloc(0)
  const headers=lines.slice(1).filter(l=>l&&!/^proxy-authorization:/i.test(l))
  headers.push('Proxy-Authorization: '+authorization)
  upstream.write([lines[0],...headers,'',''].join('\\r\\n'))
  if(rest.length)upstream.write(rest)
 })
})
server.on('error',()=>process.exit(1))
process.stdin.resume()
process.stdin.on('end',shutdown)
process.stdin.on('close',shutdown)
server.listen(0,'127.0.0.1',()=>process.stdout.write('ready:'+server.address().port+'\\n'))
`
