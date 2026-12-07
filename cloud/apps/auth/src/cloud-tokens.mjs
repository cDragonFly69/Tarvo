import { createHash, createPrivateKey, createPublicKey, randomUUID, verify } from 'node:crypto'
import { SignJWT } from 'jose'
import { AuthStoreError } from './session-store.mjs'

const MINT_TTL_SECONDS = 5 * 60
const HOST_ID = /^[A-Za-z0-9_-]{16}$/
const MACHINE_ID = /^[A-Za-z0-9_-]{16,64}$/

function configuredFlag(env, key) {
  if (env[key] === undefined || env[key] === 'false') {
    return false
  }
  if (env[key] !== 'true') {
    throw new Error(`${key} must be true or false`)
  }
  return true
}

function requireFeature(enabled) {
  if (!enabled) {
    throw new AuthStoreError(503, 'service_not_configured')
  }
}

function requireProof(condition, error = 'host_proof_invalid') {
  if (!condition) {
    throw new AuthStoreError(403, error)
  }
}

function decodeProof(text, bytes, encoding) {
  requireProof(typeof text === 'string' && text.length <= bytes * 2)
  const decoded = Buffer.from(text, encoding)
  requireProof(decoded.length === bytes && decoded.toString(encoding) === text)
  return decoded
}

function checkConnectorSignature(userId, machineId, proof) {
  requireProof(proof && typeof proof === 'object', 'host_proof_required')
  requireProof(
    Number.isSafeInteger(proof.signedAt) &&
      proof.signedAt > 0 &&
      (proof.reset === undefined || proof.reset === true)
  )
  decodeProof(proof.publicKey, 32, 'base64url')
  decodeProof(proof.nonce, 16, 'base64url')
  const signature = decodeProof(proof.signature, 64, 'base64url')
  const message = [
    'tavro-connector-host-proof/v1',
    userId,
    machineId,
    proof.publicKey,
    String(proof.signedAt),
    proof.nonce,
    proof.reset ? 'reset' : 'mint'
  ].join('\n')
  const key = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: proof.publicKey },
    format: 'jwk'
  })
  requireProof(verify(null, Buffer.from(message), key, signature))
}

function signingKey(pem) {
  if (!pem) {
    throw new Error('AUTH_SIGNING_PRIVATE_KEY is required for cloud tokens')
  }
  const privateKey = createPrivateKey(pem)
  const { kty, crv, x, y } = createPublicKey(privateKey).export({ format: 'jwk' })
  if (kty !== 'EC' || crv !== 'P-256') {
    throw new Error('AUTH_SIGNING_PRIVATE_KEY must be an ES256 P-256 key')
  }
  const kid = createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('base64url')
  return { privateKey, jwk: { kty, crv, x, y, kid, use: 'sig', alg: 'ES256' } }
}

export function cloudTokenConfiguration(issuer, env) {
  const relay = configuredFlag(env, 'AUTH_RELAY_ENABLED')
  const connector = configuredFlag(env, 'AUTH_CONNECTOR_ENABLED')
  const wake = configuredFlag(env, 'AUTH_WAKE_ENABLED')
  if (wake && !connector) {
    throw new Error('AUTH_WAKE_ENABLED requires the Tavro connector service')
  }
  const signing =
    relay || connector || env.AUTH_SIGNING_PRIVATE_KEY
      ? signingKey(env.AUTH_SIGNING_PRIVATE_KEY)
      : null
  if (
    signing &&
    (!URL.canParse(issuer) || new URL(issuer).origin !== issuer || !issuer.startsWith('https://'))
  ) {
    throw new Error('Cloud token issuer must be a canonical HTTPS origin')
  }
  return { relay, connector, wake, signing }
}

export function createCloudTokens({
  issuer,
  store,
  env = process.env,
  configuration = cloudTokenConfiguration(issuer, env),
  now = Date.now
}) {
  const { relay, connector, wake, signing } = configuration

  async function token(audience, purpose, claims) {
    const iat = Math.floor(now() / 1000)
    const exp = iat + MINT_TTL_SECONDS
    const jwt = await new SignJWT({ ...claims, purpose })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: signing.jwk.kid })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .setJti(randomUUID())
      .sign(signing.privateKey)
    return { token: jwt, expiresAt: exp * 1000 }
  }

  return {
    flags: Object.freeze({ 'relay.use': relay, 'connector.hostKey': connector }),
    jwks: () => ({ keys: signing ? [{ ...signing.jwk }] : [] }),
    async mintRelay(accessToken, body) {
      requireFeature(relay)
      const { cloud } = store.authenticate(accessToken)
      requireProof(body && typeof body.relayHostId === 'string' && HOST_ID.test(body.relayHostId))
      const publicKey = decodeProof(body.hostPublicKeyB64, 32, 'base64')
      const host = createHash('sha256').update(publicKey).digest('base64url').slice(0, 16)
      requireProof(host === body.relayHostId)
      // The relay verifies the X25519 private key with its encrypted host-control challenge.
      const issued = await token('tavro-relay', 'host-control', {
        sub: cloud.userId,
        prof: cloud.cloudProfileId,
        ...(cloud.activeOrgId && { org: cloud.activeOrgId }),
        relayHostId: host
      })
      return { relayToken: issued.token, expiresAt: issued.expiresAt }
    },
    async mintConnector(accessToken, body) {
      requireFeature(connector)
      const { cloud } = store.authenticate(accessToken)
      requireProof(body && typeof body.machineId === 'string' && MACHINE_ID.test(body.machineId))
      const { machineId, hostKey } = body
      checkConnectorSignature(cloud.userId, machineId, hostKey)
      store.acceptConnectorProof(accessToken, {
        userId: cloud.userId,
        machineId,
        publicKey: hostKey.publicKey,
        nonce: hostKey.nonce,
        signedAt: hostKey.signedAt,
        reset: hostKey.reset
      })
      const identity = { sub: cloud.userId, mid: machineId }
      const issued = await token('tavro-connector', 'connector-host', {
        ...identity,
        prof: cloud.cloudProfileId,
        ...(cloud.activeOrgId && { org: cloud.activeOrgId })
      })
      return {
        connectorToken: issued.token,
        expiresAt: issued.expiresAt,
        ...(wake && { wakeToken: await token('tavro-connector-wake', 'connector-wake', identity) })
      }
    }
  }
}
