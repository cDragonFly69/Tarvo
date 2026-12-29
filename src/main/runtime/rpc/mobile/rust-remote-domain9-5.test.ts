import { join } from 'node:path'
import nacl from 'tweetnacl'
import { beforeAll, describe, expect, it } from 'vitest'
import { runProcessSync } from '@tavro/process-host'
import {
  encodeMobileE2EEV2Transcript,
  validateMobileE2EEV2Handshake
} from '../../../../shared/remote-runtime/e2ee/mobile-e2ee-v2-contract'
import {
  openMobileE2EEV2Frame,
  sealMobileE2EEV2Frame
} from '../../../../shared/remote-runtime/e2ee/mobile-e2ee-v2-framing'
import { deriveMobileE2EEV2KeySchedule } from '../../../../shared/remote-runtime/e2ee/node/mobile-e2ee-v2-node-key-schedule'
import { encodePairingOffer } from '../../../../shared/remote-runtime/pairing/pairing'
import {
  MIN_COMPATIBLE_RUNTIME_SERVER_VERSION,
  RUNTIME_PROTOCOL_VERSION
} from '../../../../shared/remote-runtime/protocol/protocol-version'
import { classifyE2EEAuth, describeMobileE2EEAuthFailure } from './e2ee/mobile-e2ee-auth-validation'
import { createMobileE2EEOutboundMemoryBudget } from './e2ee/mobile-e2ee-outbound-memory-budget'
import { DesktopMobileE2EEV2Session } from './e2ee/mobile-e2ee-v2-desktop-session'
import {
  classifyRemotePairingHostnameViaRust,
  parseHostAccessLinkViaRust,
  verifyRemotePairingRuntimeStatusViaRust
} from './rust-mobile-pairing-bridge'
import {
  invokeMobileRemoteAsync,
  invokeMobileRemoteSync,
  MobileRemoteNdjsonClient,
  resolveMobileRemoteRustExecutable,
  RustMobileRemoteBridgeError
} from './rust-mobile-remote-bridge'
import { UnpairedDeviceAuthThrottle } from './unpaired-device-auth-throttle'
import { loadRustInprocessModule } from '../../../rust-runtime/rust-inprocess-module'

beforeAll(() => loadRustInprocessModule('native/tavro-rust/.build/wasm/tavro-rust-inprocess.wasm'))

const REAL_BIN = resolveMobileRemoteRustExecutable()

describe('Domain 9.5 Rust remote mobile/web E2EE, pairing & relay closure', () => {
  it('declares all 4 new Domain 9.5 capabilities in tavro-rust', () => {
    const res = runProcessSync({
      program: REAL_BIN,
      args: ['capabilities'],
      timeoutMs: 10_000,
      maxOutputBytes: 1024 * 1024
    })
    expect(res.code).toBe(0)
    const parsed = JSON.parse(res.stdout) as { implemented: string[] }
    expect(parsed.implemented).toContain('remote.mobile-e2ee-v2')
    expect(parsed.implemented).toContain('remote.mobile-e2ee-auth')
    expect(parsed.implemented).toContain('remote.mobile-pairing')
    expect(parsed.implemented).toContain('remote.mobile-relay-protocol')
  })

  it('interoperates E2EE v2 handshake, key schedule, and text/binary framing between tweetnacl client and Rust desktop session', () => {
    const clientKeys = nacl.box.keyPair()
    const serverKeys = nacl.box.keyPair()
    const clientNonce = nacl.randomBytes(32)
    const hello = {
      type: 'e2ee_hello',
      v: 2,
      clientPublicKeyB64: Buffer.from(clientKeys.publicKey).toString('base64'),
      clientNonceB64: Buffer.from(clientNonce).toString('base64'),
      capabilities: { framing: [2], payloadKinds: ['text', 'binary'] },
      context: {
        protocol: 'tavro-mobile-e2ee',
        initiator: 'mobile',
        responder: 'desktop',
        transport: 'relay',
        relayHostId: 'AbCdEf0123_-xyZ9'
      }
    }

    const session = DesktopMobileE2EEV2Session.create({
      hello,
      serverSecretKey: serverKeys.secretKey,
      expectedContext: { transport: 'relay', relayHostId: 'AbCdEf0123_-xyZ9' }
    })
    expect(session).not.toBeNull()

    const hs = validateMobileE2EEV2Handshake(hello, session!.ready)
    expect(hs).not.toBeNull()
    const sharedSecret = nacl.box.before(hs!.desktopPublicKey, clientKeys.secretKey)
    const sched = deriveMobileE2EEV2KeySchedule({
      sharedSecret,
      transcript: encodeMobileE2EEV2Transcript(hs!),
      clientNonce: hs!.clientNonce,
      desktopNonce: hs!.desktopNonce
    })
    expect(Buffer.from(sched.transcriptHash).toString('base64')).toBe(session!.transcriptHashB64)

    const mobileTextFrame = sealMobileE2EEV2Frame({
      payload: new TextEncoder().encode('hello-rust-desktop'),
      key: sched.mobileToDesktopKey,
      sessionId: sched.sessionId,
      direction: 'mobile-to-desktop',
      payloadKind: 'text',
      counter: 0n
    })
    const mobileTextB64 = Buffer.from(mobileTextFrame).toString('base64')
    expect(session!.openText(mobileTextB64)).toBe('hello-rust-desktop')
    // Replay at counter 0 must be rejected
    expect(session!.openText(mobileTextB64)).toBeNull()

    const mobileBinFrame = sealMobileE2EEV2Frame({
      payload: Uint8Array.from([1, 2, 3, 4]),
      key: sched.mobileToDesktopKey,
      sessionId: sched.sessionId,
      direction: 'mobile-to-desktop',
      payloadKind: 'binary',
      counter: 1n
    })
    expect(Array.from(session!.openBinary(mobileBinFrame) ?? [])).toEqual([1, 2, 3, 4])

    const desktopReplyB64 = session!.sealText('ack-from-rust')
    const openedReply = openMobileE2EEV2Frame({
      frame: Buffer.from(desktopReplyB64, 'base64'),
      key: sched.desktopToMobileKey,
      sessionId: sched.sessionId,
      direction: 'desktop-to-mobile',
      payloadKind: 'text',
      expectedCounter: 0n
    })
    expect(new TextDecoder().decode(openedReply!)).toBe('ack-from-rust')
  })

  it('classifies E2EE auth, describes failures, and enforces unpaired throttle via Rust', () => {
    const clientKeys = nacl.box.keyPair()
    const serverKeys = nacl.box.keyPair()
    const session = DesktopMobileE2EEV2Session.create({
      hello: {
        type: 'e2ee_hello',
        v: 2,
        clientPublicKeyB64: Buffer.from(clientKeys.publicKey).toString('base64'),
        clientNonceB64: Buffer.from(nacl.randomBytes(32)).toString('base64'),
        capabilities: { framing: [2], payloadKinds: ['text', 'binary'] },
        context: {
          protocol: 'tavro-mobile-e2ee',
          initiator: 'mobile',
          responder: 'desktop',
          transport: 'direct'
        }
      },
      serverSecretKey: serverKeys.secretKey,
      expectedContext: { transport: 'direct' }
    })!

    const tokenAuth = classifyE2EEAuth(
      JSON.stringify({
        type: 'e2ee_auth',
        v: 2,
        deviceToken: 'tok-123',
        transcriptHashB64: session.transcriptHashB64,
        clientCapabilities: ['transport.compressed-frames.v1']
      }),
      session,
      true
    )
    expect(tokenAuth).toEqual({
      kind: 'token',
      deviceToken: 'tok-123',
      clientCapabilities: ['transport.compressed-frames.v1']
    })

    const proofB64 = Buffer.from(new Uint8Array(64).fill(9)).toString('base64')
    const keyAuth = classifyE2EEAuth(
      JSON.stringify({
        type: 'e2ee_auth',
        v: 2,
        deviceId: 'dev-1',
        deviceProofB64: proofB64,
        transcriptHashB64: session.transcriptHashB64
      }),
      session,
      false
    )
    expect(keyAuth).toEqual({
      kind: 'device-key',
      deviceId: 'dev-1',
      deviceProofB64: proofB64
    })

    expect(describeMobileE2EEAuthFailure({ code: 'device_revoked', deviceId: 'dev-1' })).toEqual({
      sealedError: {
        type: 'e2ee_error',
        error: { code: 'device_revoked', deviceId: 'dev-1' }
      },
      closeReason: 'Unauthorized'
    })

    let triggered = 0
    let now = 1_000
    const throttle = new UnpairedDeviceAuthThrottle({
      failureThreshold: 3,
      windowMs: 60_000,
      now: () => now,
      onTrigger: () => {
        triggered += 1
      }
    })
    throttle.recordFailure()
    now += 1_000
    throttle.recordFailure()
    expect(triggered).toBe(0)
    now += 1_000
    throttle.recordFailure()
    expect(triggered).toBe(1)
  })

  it('validates pairing offers, host access links, and runtime status compatibility via Rust', () => {
    expect(classifyRemotePairingHostnameViaRust('100.77.88.99')).toBe('tailscale')
    expect(classifyRemotePairingHostnameViaRust('192.168.10.5')).toBe('lan')
    expect(classifyRemotePairingHostnameViaRust('127.0.0.1')).toBe('loopback')

    const pubB64 = Buffer.from(nacl.box.keyPair().publicKey).toString('base64')
    const link = encodePairingOffer({
      v: 2,
      endpoint: 'wss://100.77.88.99:8443',
      deviceToken: 'tok-runtime',
      publicKeyB64: pubB64,
      scope: 'runtime'
    })
    const parsed = parseHostAccessLinkViaRust(link)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.value.endpointKind).toBe('tailscale')
      expect(parsed.value.displayEndpoint).toBe('100.77.88.99:8443')
    }

    const okStatus = verifyRemotePairingRuntimeStatusViaRust(
      {
        runtimeId: 'rt-1',
        rendererGraphEpoch: 1,
        graphStatus: 'ready',
        authoritativeWindowId: 1,
        liveTabCount: 2,
        liveLeafCount: 2,
        runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION,
        minCompatibleRuntimeClientVersion: MIN_COMPATIBLE_RUNTIME_SERVER_VERSION
      },
      RUNTIME_PROTOCOL_VERSION,
      MIN_COMPATIBLE_RUNTIME_SERVER_VERSION
    )
    expect(okStatus.ok).toBe(true)

    const mobileBlocked = verifyRemotePairingRuntimeStatusViaRust(
      {
        runtimeId: 'rt-1',
        rendererGraphEpoch: 1,
        graphStatus: 'ready',
        authoritativeWindowId: 1,
        liveTabCount: 0,
        liveLeafCount: 0,
        deviceScope: 'mobile'
      },
      RUNTIME_PROTOCOL_VERSION,
      MIN_COMPATIBLE_RUNTIME_SERVER_VERSION
    )
    expect(mobileBlocked.ok).toBe(false)
  })

  it('drives persistent NDJSON relay decoder, phone protocol checks, and outbound memory budget', async () => {
    const client = new MobileRemoteNdjsonClient(REAL_BIN)
    try {
      const helloRes = await client.request<{ valid: boolean }>({
        op: 'relay_validate_phone_hello',
        value: {
          type: 'relay-hello',
          ok: true,
          credentialKind: 'invite',
          leaseExpiresAt: 4_102_444_800_000
        }
      })
      expect(helloRes.valid).toBe(true)

      const movedRes = await client.request<{ valid: boolean }>({
        op: 'relay_validate_moved',
        value: {
          type: 'relay-moved',
          v: 1,
          cellUrl: 'https://cell.tavro.dev',
          assignmentEpoch: 4
        }
      })
      expect(movedRes.valid).toBe(true)

      await client.request({ op: 'relay_decoder_create', sessionId: 'dec-1' })
      const frame = Buffer.alloc(13 + 3)
      frame[0] = 1
      frame.writeUInt32BE(42, 1)
      frame.writeUInt32BE(7, 5)
      frame.writeUInt32BE(3, 9)
      frame.write('abc', 13, 'utf8')
      const feedRes = await client.request<{
        frames: { frameType: number; id: number; ack: number; payloadB64: string }[]
      }>({
        op: 'relay_decoder_feed',
        sessionId: 'dec-1',
        chunkB64: frame.toString('base64')
      })
      expect(feedRes.frames).toHaveLength(1)
      expect(feedRes.frames[0]?.id).toBe(42)
      expect(Buffer.from(feedRes.frames[0]!.payloadB64, 'base64').toString('utf8')).toBe('abc')
      await client.request({ op: 'relay_decoder_close', sessionId: 'dec-1' })
    } finally {
      client.dispose()
    }

    const budget = createMobileE2EEOutboundMemoryBudget({
      maxQueuedBytes: 100,
      maxQueuedFrames: 2
    })
    const rel1 = budget.claimQueuedBytes(60)
    expect(rel1).not.toBeNull()
    expect(budget.claimQueuedBytes(50)).toBeNull()
    rel1!()
    expect(budget.evidence().queuedBytes).toBe(0)
  })

  it('returns exactly what the tavro-rust binary returns when run in-process', async () => {
    const b64 = (length: number, value: number): string =>
      Buffer.alloc(length, value).toString('base64')
    const seal = (length: number) => ({
      op: 'e2ee_v2_seal_frame',
      payloadB64: b64(length, 7),
      keyB64: b64(32, 1),
      sessionIdB64: b64(32, 2),
      direction: 'desktop-to-mobile',
      payloadKind: 'binary',
      counter: 9
    })
    const { frameB64 } = invokeMobileRemoteSync<{ frameB64: string }>(seal(300_000))
    const open = (frame: string) => ({
      op: 'e2ee_v2_open_frame',
      frameB64: frame,
      keyB64: b64(32, 1),
      sessionIdB64: b64(32, 2),
      direction: 'desktop-to-mobile',
      payloadKind: 'binary',
      expectedCounter: 9
    })
    const tampered = Buffer.from(frameB64, 'base64')
    tampered[tampered.length - 1] ^= 1
    const budget = {
      maxBufferedBytes: 100,
      maxQueuedBytes: 100,
      maxQueuedFrames: 2,
      maxSocketSources: 2,
      queuedBytes: 60,
      queuedFrames: 1,
      socketBuffered: {}
    }
    for (const payload of [
      seal(1),
      seal(300_000),
      open(frameB64),
      open(tampered.toString('base64')),
      { op: 'pairing_classify_hostname', hostname: '100.77.88.99' },
      { op: 'outbound_budget_claim', state: budget, bytes: 41 },
      { op: 'outbound_budget_claim', state: budget, bytes: 40 }
    ]) {
      expect(invokeMobileRemoteSync(payload)).toEqual(await invokeMobileRemoteAsync(payload))
    }
    expect(invokeMobileRemoteSync(open(tampered.toString('base64')))).toEqual({
      plaintextB64: null
    })
  })

  it('throws RustMobileRemoteBridgeError explicitly when tavro-rust binary is missing (no silent fallback)', async () => {
    const missingBin = join(process.cwd(), 'nonexistent-tavro-rust-binary-95')
    expect(() => invokeMobileRemoteSync({ op: 'nope' })).toThrow(RustMobileRemoteBridgeError)

    await expect(
      invokeMobileRemoteAsync(
        { op: 'pairing_classify_hostname', hostname: '127.0.0.1' },
        missingBin
      )
    ).rejects.toThrow(RustMobileRemoteBridgeError)

    const worker = new MobileRemoteNdjsonClient(missingBin)
    try {
      await expect(
        worker.request({ op: 'pairing_classify_hostname', hostname: '127.0.0.1' })
      ).rejects.toThrow(RustMobileRemoteBridgeError)
    } finally {
      worker.dispose()
    }
  })
})
