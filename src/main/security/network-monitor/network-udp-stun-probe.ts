import { randomBytes } from 'node:crypto'
import { createSocket } from 'node:dgram'
import { isIP } from 'node:net'

const STUN_TIMEOUT_MS = 1_800
const STUN_ENDPOINTS: readonly { host: string; port: number }[] = [
  { host: 'stun.cloudflare.com', port: 3478 },
  { host: 'stun.l.google.com', port: 19302 }
]

/** Decode RFC 5389 STUN Binding Response XOR-MAPPED-ADDRESS (0x0020) or MAPPED-ADDRESS (0x0001). */
export function parseStunMappedIpv4(buf: Buffer): string | null {
  if (!Buffer.isBuffer(buf) || buf.length < 20 || buf.readUInt32BE(4) !== 0x2112a442) {
    return null
  }
  const cookie = [0x21, 0x12, 0xa4, 0x42] as const
  let offset = 20
  let fallbackMapped: string | null = null
  while (offset + 4 <= buf.length) {
    const attrType = buf.readUInt16BE(offset)
    const attrLen = buf.readUInt16BE(offset + 2)
    offset += 4
    if (offset + attrLen > buf.length) {
      break
    }
    if (attrType === 0x0020 && attrLen >= 8 && buf[offset + 1] === 0x01) {
      const ip = [0, 1, 2, 3].map((i) => buf[offset + 4 + i]! ^ cookie[i]!).join('.')
      return isIP(ip) === 4 ? ip : null
    }
    if (attrType === 0x0001 && attrLen >= 8 && buf[offset + 1] === 0x01 && !fallbackMapped) {
      const ip = [0, 1, 2, 3].map((i) => buf[offset + 4 + i]!).join('.')
      if (isIP(ip) === 4) {
        fallbackMapped = ip
      }
    }
    offset += (attrLen + 3) & ~3
  }
  return fallbackMapped
}

function probeSingleStunUdp(
  host: string,
  port: number,
  timeoutMs: number
): Promise<{ reachable: boolean; ip: string | null }> {
  return new Promise((resolve) => {
    const socket = createSocket('udp4')
    const msg = Buffer.alloc(20)
    msg.writeUInt16BE(0x0001, 0)
    msg.writeUInt16BE(0x0000, 2)
    msg.writeUInt32BE(0x2112a442, 4)
    randomBytes(12).copy(msg, 8)
    let settled = false
    const finish = (value: { reachable: boolean; ip: string | null }) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      try {
        socket.close()
      } catch {
        // Ignore already-closed socket.
      }
      resolve(value)
    }
    const timer = setTimeout(() => finish({ reachable: false, ip: null }), timeoutMs)
    timer.unref?.()
    socket.on('error', () => finish({ reachable: false, ip: null }))
    socket.on('message', (buf) => {
      const ip = parseStunMappedIpv4(buf)
      if (ip) {
        finish({ reachable: true, ip })
      }
    })
    socket.send(msg, port, host, (error) => {
      if (error) {
        finish({ reachable: false, ip: null })
      }
    })
  })
}

export async function probeUdpStunEgress(
  timeoutMs = STUN_TIMEOUT_MS
): Promise<{ reachable: boolean; ip: string | null }> {
  for (const endpoint of STUN_ENDPOINTS) {
    const res = await probeSingleStunUdp(endpoint.host, endpoint.port, timeoutMs)
    if (res.reachable && res.ip) {
      return res
    }
  }
  return { reachable: false, ip: null }
}
