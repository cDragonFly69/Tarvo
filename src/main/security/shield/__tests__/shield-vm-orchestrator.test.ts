import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { connect, createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildVmRunArgs } from '../vm/shield-vm-orchestrator'
import { stopShieldVm } from '../vm/shield-vm-net-sidecar'
import { attachProxy, guestBridge } from '../vm/shield-vm-proxy'

it('binds only explicit directories and rejects home', async () => {
  const root = process.cwd()
  const workspace = join(root, 'src')
  const account = join(root, 'docs')
  await expect(buildVmRunArgs([workspace], homedir(), 'UTC', 'test')).rejects.toMatchObject({
    code: 'SHIELD_VM_UNAVAILABLE'
  })
  await expect(buildVmRunArgs([homedir()], account, 'UTC', 'test')).rejects.toMatchObject({
    code: 'SHIELD_VM_UNAVAILABLE'
  })
})
it('forwards simultaneous binary streams only to the managed endpoint', async () => {
  const server = createServer((socket) => socket.pipe(socket))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const child = spawn('node', ['-e', guestBridge, '0'])
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('No listener')
    }
    const guestPort = await attachProxy(child, address.port)
    await Promise.all(
      [1, 2].map(async (id) => {
        const socket = connect(guestPort, '127.0.0.1')
        try {
          socket.write(Buffer.from([id, 0, 255]))
          expect((await once(socket, 'data'))[0]).toEqual(Buffer.from([id, 0, 255]))
        } finally {
          socket.destroy()
        }
      })
    )
  } finally {
    server.close()
    await stopShieldVm(child)
    expect(child.listenerCount('error')).toBe(0)
    expect(child.stdin.listenerCount('drain')).toBe(0)
    expect(child.listenerCount('close')).toBe(0)
  }
})
