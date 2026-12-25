import { isIP } from 'node:net'

/** Internal connectivity / DNS probes (1.1.1.1, 8.8.8.8, 172.217.*) are noise in the list. */
export function isBareAddressDomain(domain: string): boolean {
  let host = domain.trim()
  if (!host) {
    return false
  }
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(host)
  if (bracketed) {
    host = bracketed[1]
  } else if (/^[^:]+:\d+$/.test(host)) {
    host = host.slice(0, host.lastIndexOf(':'))
  }
  if (isIP(host) === 0) {
    return false
  }
  // Loopback is the app's own local IPC/proxy traffic, not an external bare IP probe.
  if (host === '127.0.0.1' || host === '::1' || host === '0:0:0:0:0:0:0:1') {
    return false
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(host)
  return !(mapped && mapped[1] === '127.0.0.1')
}
