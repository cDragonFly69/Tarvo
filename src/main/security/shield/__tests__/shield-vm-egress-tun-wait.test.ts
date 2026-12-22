import { spawn } from 'node:child_process'
import { hostname } from 'node:os'
import { expect, it } from 'vitest'
import { egressProbe } from '../vm/shield-vm-egress-probe'

/**
 * Runs the real in-sandbox probe script with `node:os` / `node:fs/promises` /
 * `node:dns` / `node:https` stubbed, so the polling loop and result parsing are
 * exercised as written (not a copy).
 */
function runProbe(
  tunAfterCalls: number
): Promise<{ json: Record<string, unknown>; polls: number }> {
  const body = egressProbe
    .replaceAll('process.argv[1]', JSON.stringify(hostname()))
    .replaceAll('process.argv[2]', JSON.stringify('api.anthropic.com'))
  const wrapper = `
const Module=require('node:module'), orig=Module._load
let calls=0
Module._load=function(request){
 if(request==='node:os'){const os=orig.apply(this,arguments);os.networkInterfaces=()=>{calls++;return calls>${tunAfterCalls}?{tun0:{}}:{lo:{}}};return os}
 if(request==='node:fs/promises'){const fs=orig.apply(this,arguments);fs.readFile=async()=>'x /etc/resolv.conf ro,';return fs}
 if(request==='node:dns'){const dns=orig.apply(this,arguments);Object.defineProperty(dns,'promises',{value:{resolve4:async()=>['1.2.3.4']},configurable:true});return dns}
 if(request==='node:https'){return{get:(url,opts,cb)=>{setTimeout(()=>cb({resume(){}}),5);return{on(){},end(){}}}}}
 return orig.apply(this,arguments)
}
console.log=(...a)=>{process.stdout.write(a.join(' ')+'\\n')}
const reallyExit=process.exit.bind(process)
process.exit=()=>{process.stdout.write('POLLS='+calls+'\\n',()=>reallyExit(0))}
${body}
`
  return new Promise((resolve, reject) => {
    const child = spawn('node', ['-e', wrapper], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', reject)
    child.on('close', () => {
      const jsonLine = out.split('\n').find((l) => l.startsWith('{"ok"'))
      const polls = /POLLS=(\d+)/.exec(out)
      if (!jsonLine || !polls) {
        reject(new Error(`unexpected probe output: ${out}`))
        return
      }
      resolve({ json: JSON.parse(jsonLine), polls: Number(polls[1]) })
    })
  })
}

it('waits for tun0 to appear instead of failing the first probe', async () => {
  const { json, polls } = await runProbe(3)
  expect(polls).toBeGreaterThanOrEqual(4)
  expect(json).toMatchObject({ ok: true, dns: true, https: true })
})

it('fails closed after the bounded wait when tun0 never appears', async () => {
  const { json } = await runProbe(1_000_000)
  expect(json).toMatchObject({ ok: false, dns: false, https: false })
}, 20000)
