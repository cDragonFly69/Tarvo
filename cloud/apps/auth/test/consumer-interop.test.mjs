import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { createLocalJWKSet } from 'jose'
import { createRelayTokenVerifier } from '../../relay/src/authentication/relay-token-verifier.ts'
import { verifyWakeToken } from '../../connector-wake/src/jwt.ts'
import { signConnectorHostProof } from '../../../../src/main/connector-cloud/connector-host-key.ts'
import { createCloudTokens } from '../src/cloud-tokens.mjs'
import { USER, exchange, open } from './session-fixture.mjs'

test('the desktop host proof and the shipped relay/wake verifiers interoperate with the auth issuer', async (t) => {
  const { store, now } = open(t, ':memory:', Date.now())
  store.syncIdentity(USER, [])
  const { accessToken, cloud } = exchange(store)
  const issuer = 'https://tavro.example.test'
  const signingKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
  const tokens = createCloudTokens({
    issuer,
    store,
    now,
    env: {
      AUTH_RELAY_ENABLED: 'true',
      AUTH_CONNECTOR_ENABLED: 'true',
      AUTH_WAKE_ENABLED: 'true',
      AUTH_SIGNING_PRIVATE_KEY: signingKey.export({ format: 'pem', type: 'pkcs8' })
    }
  })
  const host = generateKeyPairSync('x25519').publicKey.export({ format: 'jwk' })
  const publicKey = Buffer.from(host.x, 'base64url')
  const relayHostId = createHash('sha256').update(publicKey).digest('base64url').slice(0, 16)
  const { relayToken } = await tokens.mintRelay(accessToken, {
    relayHostId,
    hostPublicKeyB64: publicKey.toString('base64')
  })
  const verifyRelay = createRelayTokenVerifier(
    { authIssuer: issuer, authAudience: 'tavro-relay' },
    createLocalJWKSet(tokens.jwks())
  )
  const relayClaims = await verifyRelay(relayToken)
  assert.equal(relayClaims?.sub, USER.id)
  assert.equal(relayClaims.prof, cloud.cloudProfileId)
  assert.equal(relayClaims.relayHostId, relayHostId)
  const machineId = 'machine-interop-test-id'
  const keys = generateKeyPairSync('ed25519')
  const hostKey = signConnectorHostProof(
    { privateKey: keys.privateKey, publicKey: keys.publicKey.export({ format: 'jwk' }).x },
    { userId: USER.id, machineId, signedAt: now(), reset: false }
  )
  const { connectorToken, wakeToken } = await tokens.mintConnector(accessToken, {
    machineId,
    hostKey
  })
  const wakeEnv = { WAKE_AUTH_ISSUER: issuer, WAKE_JWKS: JSON.stringify(tokens.jwks()) }
  assert.deepEqual(await verifyWakeToken(wakeEnv, wakeToken.token), {
    ok: true,
    hostId: `${USER.id}:${machineId}`
  })
  assert.deepEqual(await verifyWakeToken(wakeEnv, connectorToken), {
    ok: false,
    reason: 'invalid',
    code: 'aud'
  })
  assert.equal(await verifyRelay(wakeToken.token), null)
})
