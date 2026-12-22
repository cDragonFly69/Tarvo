import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { connect, type Socket } from 'node:net'
import { createInterface } from 'node:readline'

// Only the fixed host listener is reachable through this multiplexed stdio pipe.
export const guestBridge = `
const net=require('node:net'), sockets=new Map()
let id=0
function send(key,data){
 if(!process.stdout.write(JSON.stringify([key,data])+'\\n')){
 for(const s of sockets.values())s.pause()
 }
}
process.stdout.on('drain',()=>{for(const s of sockets.values())s.resume()})
const server=net.createServer(s=>{
 if(sockets.size>=128)return s.destroy()
 const key=++id
 sockets.set(key,s)
 send(key,'')
 s.on('data',b=>send(key,b.toString('base64')))
 s.on('error',()=>s.destroy())
 s.on('close',()=>{sockets.delete(key);send(key,null)})
}).listen(Number(process.argv[1]),'127.0.0.1',()=>console.log('ready:'+server.address().port))
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const [key,data]=JSON.parse(line),s=sockets.get(key)
 if(data===null)s?.end()
 else if(s&&!s.write(Buffer.from(data,'base64'))){
 process.stdin.pause()
 const resume=()=>{s.off('drain',resume);s.off('close',resume);process.stdin.resume()}
 s.once('drain',resume)
 s.once('close',resume)
 }
}).on('close',()=>process.exit())
`

/**
 * Attaches the host side of the stdio bridge to the host-side forwarder at
 * `port` (the managed listener port). The guest bridge (container) already
 * opens an unauthenticated loopback socket; the host forwarder injects the
 * managed credential on CONNECT before it reaches that listener.
 *
 * The child (`guestBridge` inside the gateway, or `hostBridgeForwarder`)
 * prints `ready:<guestPort>` only after its listener is listening; this
 * promise resolves with that port and never earlier. Only the startup wait
 * uses one-shot listeners: after `ready`, stdin `drain`/`error` and child
 * `error`/`close` listeners stay attached so backpressure recovers, a broken
 * pipe never crashes the host, and child exit tears every socket down and
 * detaches the listeners.
 */
export function attachProxy(child: ChildProcessWithoutNullStreams, port: number): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const sockets = new Map<number, Socket>()
    const lines = createInterface({ input: child.stdout })
    let settled = false
    const stopLines = () => {
      lines.removeAllListeners('line')
      lines.close()
    }
    const destroyChannels = () => {
      for (const s of sockets.values()) {
        s.destroy()
      }
      sockets.clear()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let drain: (() => void) | undefined
    // Once the bridge is closed, detach every listener so no error event is
    // left unhandled on the child or its stdin.
    const detach = () => {
      clearTimeout(timer)
      child.off('error', fail)
      child.off('close', startupClosed)
      child.off('error', runtimeClosed)
      child.off('close', runtimeClosed)
      child.stdin.off('error', runtimeClosed)
      if (drain) {
        child.stdin.off('drain', drain)
      }
    }
    const fail = (error: Error) => {
      if (settled) {
        return
      }
      settled = true
      detach()
      stopLines()
      destroyChannels()
      child.stdin.destroy()
      reject(error)
      child.kill()
    }
    function startupClosed() {
      fail(new Error('虚拟环境代理已关闭'))
    }
    // Runtime listeners stay attached after `ready`: a stream or child error
    // tears the bridge down instead of crashing the host, and a child exit
    // reclaims every channel immediately.
    function runtimeClosed() {
      if (settled) {
        return
      }
      settled = true
      detach()
      stopLines()
      destroyChannels()
      if (!child.stdin.destroyed) {
        child.stdin.destroy()
      }
    }
    timer = setTimeout(() => fail(new Error('虚拟环境启动超时')), 15000)
    child.on('error', fail)
    child.on('close', startupClosed)
    child.on('error', runtimeClosed)
    child.on('close', runtimeClosed)
    child.stdin.on('error', runtimeClosed)
    child.stderr.resume()
    const send = (id: number, data: string | null) => {
      if (!child.stdin.writable) {
        return
      }
      if (!child.stdin.write(`${JSON.stringify([id, data])}\n`)) {
        for (const s of sockets.values()) {
          s.pause()
        }
      }
    }
    drain = () => {
      for (const s of sockets.values()) {
        s.resume()
      }
    }
    child.stdin.on('drain', drain)
    lines.on('line', (line) => {
      if (settled) {
        return
      }
      const readyMatch = /^ready:(\d{1,5})$/.exec(line)
      if (readyMatch) {
        clearTimeout(timer)
        child.off('error', fail)
        child.off('close', startupClosed)
        resolve(Number(readyMatch[1]))
        return
      }
      try {
        const [id, data] = JSON.parse(line)
        if (!Number.isSafeInteger(id) || (data !== null && typeof data !== 'string')) {
          throw new Error('Invalid proxy frame')
        }
        if (data === '') {
          if (sockets.size >= 128 || sockets.has(id)) {
            throw new Error('Invalid proxy channel')
          }
          const s = connect(port, '127.0.0.1')
          sockets.set(id, s)
          s.on('data', (b) => send(id, b.toString('base64')))
          s.on('error', () => s.destroy())
          s.once('close', () => {
            sockets.delete(id)
            if (child.stdin.writable) {
              send(id, null)
            }
          })
        } else {
          const s = sockets.get(id)
          if (data === null) {
            s?.end()
          } else if (s && !s.write(Buffer.from(data, 'base64'))) {
            lines.pause()
            const resume = () => {
              s.off('drain', resume)
              s.off('close', resume)
              lines.resume()
            }
            s.once('drain', resume)
            s.once('close', resume)
          }
        }
      } catch {
        fail(new Error('无效虚拟环境代理帧'))
      }
    })
  })
}
