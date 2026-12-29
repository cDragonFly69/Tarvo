import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import nacl from 'tweetnacl'
import { WebSocketServer } from 'ws'
import { beforeAll, expect, it } from 'vitest'
import { E2EEChannel } from '../../../runtime/rpc/mobile/e2ee/e2ee-channel'
import { listEnvironments } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  useInlineEnvironmentStoreForCli,
  closeAdmittedEnvironmentStore
} from '../../../../shared/remote-runtime/host-store/runtime-environment-store-execution'
import { encodePairingOffer } from '../../../../shared/remote-runtime/pairing/pairing'
import { configureRemoteRuntimeE2EEV2HostLatch } from '../../../../shared/remote-runtime/e2ee/node/remote-runtime-e2ee-v2-host-latch'
import {
  verifyAndAddRuntimeEnvironmentFromPairingCode as add,
  verifyAndRepairRuntimeEnvironmentFromPairingCode as repair
} from './runtime-environment-pairing-verification'
import { loadRustInprocessModule } from '../../../rust-runtime/rust-inprocess-module'

beforeAll(() => loadRustInprocessModule('native/tavro-rust/.build/wasm/tavro-rust-inprocess.wasm'))

it('only persists a compatible runtime and keeps its identity across interrupted repairs and restarts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-pair-'))
  useInlineEnvironmentStoreForCli()
  configureRemoteRuntimeE2EEV2HostLatch(directory)
  const keys = nacl.box.keyPair()
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  const token = Buffer.from(nacl.randomBytes(24)).toString('hex')
  const status = {
    runtimeId: 'first',
    rendererGraphEpoch: 0,
    graphStatus: 'ready',
    authoritativeWindowId: null,
    liveTabCount: 0,
    liveLeafCount: 0,
    deviceScope: 'runtime',
    runtimeProtocolVersion: 1
  }
  let interrupt = false
  try {
    server.on('connection', (ws) => {
      const channel = new E2EEChannel(ws, {
        serverSecretKey: keys.secretKey,
        resolveAuthenticatedDevice: (candidate) =>
          candidate === token
            ? {
                deviceId: 'test',
                scope: 'runtime',
                clientId: candidate,
                callerFingerprint: 'test',
                credentialRevision: 0,
                deviceToken: candidate
              }
            : null,
        onError: (code, reason) => ws.close(code, reason),
        onReady: () => {}
      })
      channel.onMessage((body, reply) => {
        const { id } = JSON.parse(body)
        if (interrupt) {
          ws.terminate()
          return
        }
        reply(
          JSON.stringify({ id, ok: true, result: status, _meta: { runtimeId: status.runtimeId } })
        )
      })
      ws.on('message', (data) => channel.handleRawMessage(data.toString()))
    })
    await once(server, 'listening')
    const addr = server.address()
    if (!addr || typeof addr === 'string') {
      throw new Error('Missing loopback port')
    }
    const pairingCode = encodePairingOffer({
      v: 2,
      scope: 'runtime',
      endpoint: `ws://127.0.0.1:${addr.port}`,
      publicKeyB64: Buffer.from(keys.publicKey).toString('base64'),
      deviceToken: token
    })
    const input = { name: 'Test host', pairingCode, allowLoopback: true }
    expect(await add(directory, { ...input, allowLoopback: false })).toMatchObject({
      ok: false,
      kind: 'host-unreachable'
    })
    expect(await add(directory, input)).toMatchObject({ ok: false, kind: 'protocol-incompatible' })
    expect(await listEnvironments(directory)).toHaveLength(0)
    status.runtimeProtocolVersion = 3
    const initial = await add(directory, input)
    if (!initial.ok) {
      throw new Error(initial.message)
    }
    const selector = initial.environment.id
    expect(JSON.stringify(initial)).not.toContain(token)
    interrupt = true
    expect(await repair(directory, { selector, pairingCode })).toMatchObject({
      ok: false,
      kind: 'connection-interrupted'
    })
    expect(await listEnvironments(directory)).toMatchObject([
      { id: selector, pairingRevision: initial.environment.pairingRevision }
    ])
    interrupt = false
    status.runtimeId = 'restarted'
    expect(await repair(directory, { selector, pairingCode })).toMatchObject({
      ok: true,
      environment: { id: selector }
    })
    expect(await add(directory, { ...input, name: 'Another name' })).toMatchObject({
      ok: true,
      updatedExisting: true
    })
    expect(await listEnvironments(directory)).toMatchObject([
      { id: selector, name: 'Test host', runtimeId: 'restarted' }
    ])
  } finally {
    for (const client of server.clients) {
      client.terminate()
    }
    await new Promise<void>((resolve) => server.close(() => resolve()))
    configureRemoteRuntimeE2EEV2HostLatch(null)
    await closeAdmittedEnvironmentStore()
    await rm(directory, { recursive: true, force: true })
  }
})
