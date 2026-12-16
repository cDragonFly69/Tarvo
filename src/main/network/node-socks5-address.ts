// Encodes SOCKS5 CONNECT targets, including IPv4 and IPv4-mapped IPv6 literals.

import { isIP } from 'node:net'

function ipv4Bytes(host: string): Buffer {
  return Buffer.from(host.split('.').map((part) => Number(part) & 0xff))
}

function expandIpv6Groups(part: string): string[] {
  if (!part) {
    return []
  }
  const pieces = part.split(':')
  const last = pieces.at(-1)
  if (last?.includes('.')) {
    const octets = last.split('.').map((value) => Number(value))
    if (octets.length !== 4 || octets.some((value) => !Number.isInteger(value))) {
      throw new Error('SOCKS5 target address is invalid.')
    }
    pieces.splice(
      -1,
      1,
      ((octets[0]! << 8) | octets[1]!).toString(16),
      ((octets[2]! << 8) | octets[3]!).toString(16)
    )
  }
  return pieces
}

function ipv6Bytes(host: string): Buffer {
  const literal = host.replace(/^\[|\]$/g, '')
  let groups: string[]
  if (literal.includes('::')) {
    const [head = '', tail = ''] = literal.split('::')
    const headParts = expandIpv6Groups(head)
    const tailParts = expandIpv6Groups(tail)
    const missing = 8 - headParts.length - tailParts.length
    groups = [
      ...headParts,
      ...Array.from({ length: Math.max(0, missing) }, () => '0'),
      ...tailParts
    ]
  } else {
    groups = expandIpv6Groups(literal)
  }
  if (groups.length !== 8) {
    throw new Error('SOCKS5 target address is invalid.')
  }
  const bytes = Buffer.alloc(16)
  groups.forEach((group, index) => {
    bytes.writeUInt16BE(Number.parseInt(group || '0', 16) & 0xffff, index * 2)
  })
  return bytes
}

export function encodeSocks5Target(host: string, port: number): Buffer {
  const family = isIP(host)
  let address: Buffer
  if (family === 4) {
    address = Buffer.concat([Buffer.from([0x01]), ipv4Bytes(host)])
  } else if (family === 6) {
    address = Buffer.concat([Buffer.from([0x04]), ipv6Bytes(host)])
  } else {
    const name = Buffer.from(host, 'utf8')
    if (name.length === 0 || name.length > 255) {
      throw new Error('SOCKS5 target hostname is invalid.')
    }
    address = Buffer.concat([Buffer.from([0x03, name.length]), name])
  }
  const portBytes = Buffer.alloc(2)
  portBytes.writeUInt16BE(port, 0)
  return Buffer.concat([address, portBytes])
}
