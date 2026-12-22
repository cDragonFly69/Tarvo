import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { connect, createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildVmRunArgs, stopShieldVm } from '../vm/shield-vm-orchestrator'
import { attachProxy, guestBridge } from '../vm/shield-vm-proxy'

it('binds only explicit directories and rejects home', async () => {
  const root = process.cwd()
  const workspace = join(root, 'src')
  const account = join(root, 'docs')
  const args = await buildVmRunArgs([workspace], account, 'Asia/Tokyo', 'test')
  expect(args.filter((v) => v.startsWith('type='))).toEqual([
    `type=bind,src=${workspace},dst=/workspace,bind-recursive=disabled`,
    `type=bind,src=${account},dst=/profile,bind-recursive=disabled`
  ])
  expect(args).toEqual(
    expect.arrayContaining([
      '--network=none',
      '--read-only',
      '--cap-drop=ALL',
      'dev-sandbox',
      'LANG=en_US.UTF-8',
      'TZ=Asia/Tokyo',
      'HTTPS_PROXY=http://127.0.0.1:8123'
    ])
  )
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
    await stopShieldVm(child)
    server.close()
  }
})
