import { randomBytes as nodeRandomBytes } from 'node:crypto'
import type {
  MobileE2EETransport,
  MobileE2EEV2Ready
} from '../../../../../shared/remote-runtime/e2ee/mobile-e2ee-v2-contract'
import { REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES } from '../../../../../shared/remote-runtime/remote-runtime-memory-limits'
import {
  createMobileE2EEV2SessionViaRust,
  openMobileE2EEV2FrameViaRust,
  sealMobileE2EEV2FrameViaRust
} from '../rust-mobile-remote-bridge'

const MOBILE_E2EE_V2_FRAME_OVERHEAD_BYTES = 82
export const MAX_MOBILE_E2EE_V2_TEXT_FRAME_BASE64_CHARACTERS =
  Math.ceil((REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES + MOBILE_E2EE_V2_FRAME_OVERHEAD_BYTES) / 3) * 4

export type DesktopMobileE2EEV2Context = {
  transport: MobileE2EETransport
  relayHostId?: string
}

let nextRustSessionSeq = 1

export class DesktopMobileE2EEV2Session {
  private inboundCounter = 0n
  private outboundCounter = 0n

  private constructor(
    readonly ready: MobileE2EEV2Ready,
    readonly transcriptHashB64: string,
    private readonly mobileToDesktopKey: Uint8Array,
    private readonly desktopToMobileKey: Uint8Array,
    private readonly sessionId: Uint8Array
  ) {}

  static create(args: {
    hello: unknown
    serverSecretKey: Uint8Array
    expectedContext: DesktopMobileE2EEV2Context
    randomBytes?: (length: number) => Uint8Array
  }): DesktopMobileE2EEV2Session | null {
    const desktopNonce = (args.randomBytes ?? ((length: number) => nodeRandomBytes(length)))(32)
    const created = createMobileE2EEV2SessionViaRust({
      sessionId: `v2-${nextRustSessionSeq++}`,
      hello: args.hello,
      serverSecretKey: args.serverSecretKey,
      expectedTransport: args.expectedContext.transport,
      expectedRelayHostId: args.expectedContext.relayHostId,
      desktopNonce
    })
    if (!created.ok) {
      return null
    }
    return new DesktopMobileE2EEV2Session(
      created.ready,
      created.transcriptHashB64,
      Buffer.from(created.mobileToDesktopKeyB64, 'base64'),
      Buffer.from(created.desktopToMobileKeyB64, 'base64'),
      Buffer.from(created.derivedSessionIdB64, 'base64')
    )
  }

  openText(frameB64: string): string | null {
    const frame = decodeCanonicalBase64(frameB64, MAX_MOBILE_E2EE_V2_TEXT_FRAME_BASE64_CHARACTERS)
    if (!frame) {
      return null
    }
    const plaintext = this.open(frame, 'text')
    return plaintext ? new TextDecoder().decode(plaintext) : null
  }

  openBinary(frame: Uint8Array): Uint8Array | null {
    return this.open(frame, 'binary')
  }

  sealText(plaintext: string): string {
    return Buffer.from(this.seal(new TextEncoder().encode(plaintext), 'text')).toString('base64')
  }

  sealBinary(plaintext: Uint8Array): Uint8Array {
    return this.seal(plaintext, 'binary')
  }

  private open(frame: Uint8Array, payloadKind: 'text' | 'binary'): Uint8Array | null {
    const plaintext = openMobileE2EEV2FrameViaRust({
      frame,
      key: this.mobileToDesktopKey,
      sessionId: this.sessionId,
      direction: 'mobile-to-desktop',
      payloadKind,
      expectedCounter: this.inboundCounter
    })
    if (plaintext) {
      this.inboundCounter++
    }
    return plaintext
  }

  private seal(plaintext: Uint8Array, payloadKind: 'text' | 'binary'): Uint8Array {
    const frame = sealMobileE2EEV2FrameViaRust({
      payload: plaintext,
      key: this.desktopToMobileKey,
      sessionId: this.sessionId,
      direction: 'desktop-to-mobile',
      payloadKind,
      counter: this.outboundCounter
    })
    this.outboundCounter++
    return frame
  }
}

function decodeCanonicalBase64(value: string, maxEncodedCharacters: number): Uint8Array | null {
  if (
    value.length > maxEncodedCharacters ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) {
    return null
  }
  const bytes = Buffer.from(value, 'base64')
  return bytes.toString('base64') === value ? bytes : null
}
