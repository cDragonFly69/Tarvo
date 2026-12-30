import WebSocket from 'ws'
import { protectedTunnelAgent } from '../../../network/managed/protected-tunnel-agent'
import { RELAY_HOST_CAPABILITY_HEADERS } from './relay-control-protocol'

export function createRelayControlSocket(url: string, relayJwt: string): WebSocket {
  return new WebSocket(url, {
    agent: protectedTunnelAgent(new URL(url)),
    headers: { authorization: `Bearer ${relayJwt}`, ...RELAY_HOST_CAPABILITY_HEADERS },
    perMessageDeflate: false,
    maxPayload: 64 * 1024
  })
}
