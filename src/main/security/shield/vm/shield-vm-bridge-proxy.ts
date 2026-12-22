/**
 * The host listener needs the per-session Basic credential carried in the
 * endpoint URL, but the raw stdio bridge forwards bytes without adding one.
 * This local proxy supplies `Proxy-Authorization` on CONNECT and forwards to
 * the bridge, so the gateway's only egress is the authenticated listener.
 */
export const authorizedBridgeProxy = `
;(()=>{
 const netMod=require('node:net')
 const [port, authorization] = [Number(process.argv[3]), process.argv[4]]
 const header=Buffer.from('Proxy-Authorization: '+authorization+'\\r\\n')
 netMod.createServer((client)=>{
  client.once('data',(chunk)=>{
   const head=chunk.toString('latin1')
   const first=chunk.indexOf('\\r\\n')
   const inject=first>=0&&/^CONNECT\\s/i.test(head)&&!/\\r\\nproxy-authorization:/i.test(head)
   const out=inject?Buffer.concat([chunk.subarray(0,first+2),header,chunk.subarray(first+2)]):chunk
   const upstream=netMod.connect(port,'127.0.0.1')
   upstream.on('connect',()=>{upstream.write(out);client.pipe(upstream);upstream.pipe(client)})
   const drop=()=>{client.destroy();upstream.destroy()}
   upstream.on('error',drop)
   client.on('error',drop)
   client.on('close',()=>upstream.destroy())
   upstream.on('close',()=>client.destroy())
  })
 }).listen(port+1,'127.0.0.1')
})()
`

export function endpointAuthorization(endpoint: string): string {
  const url = new URL(endpoint)
  if (!url.username && !url.password) {
    throw new Error('Missing managed endpoint credential')
  }
  return `Basic ${Buffer.from(
    `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
  ).toString('base64')}`
}
