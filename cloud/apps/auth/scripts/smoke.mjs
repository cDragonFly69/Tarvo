import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deployment } from '../src/deployment.mjs'
import { startAuthService } from '../src/service.mjs'

const directory = await mkdtemp(join(tmpdir(), 'tavro-auth-smoke-'))
const random = () => randomBytes(32).toString('base64url')
const config = deployment({
  NODE_ENV: 'production',
  AUTH_ORIGIN: 'https://login.example.test',
  AUTH_DATABASE_PATH: join(directory, 'auth.sqlite'),
  AUTH_SESSION_KEY: random(),
  WORKOS_API_KEY: random(),
  WORKOS_CLIENT_ID: 'client_deployment_smoke'
})
let runtime
async function start() {
  runtime = startAuthService({ ...config, port: 0 })
  await once(runtime.server, 'listening')
  return `http://127.0.0.1:${runtime.server.address().port}`
}
async function post(origin, path, body) {
  return fetch(origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000)
  })
}
const checks = []
try {
  let origin = await start()
  for (const [path, expected] of [
    ['/healthz', { status: 'ok' }],
    ['/readyz', { status: 'ready' }],
    ['/v1/desktop/auth/clients/tavro-desktop', { clientId: 'tavro-desktop' }],
    ['/v1/desktop/auth/clients/tavro-server', { clientId: 'tavro-server' }],
    ['/.well-known/jwks.json', { keys: [] }]
  ]) {
    const response = await fetch(origin + path, { signal: AbortSignal.timeout(5000) })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), expected)
  }
  checks.push('HTTP liveness, database readiness, client registrations and disabled cloud keys')
  const login = await fetch(`${origin}/sign-in`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000)
  })
  assert.equal(login.status, 303)
  const target = new URL(login.headers.get('Location'))
  assert.equal(target.origin, 'https://api.workos.com')
  assert.equal(target.searchParams.get('redirect_uri'), `${config.origin}/auth/callback`)
  assert.match(login.headers.get('Set-Cookie'), /HttpOnly/)
  checks.push(
    'Real SDK produces the configured OAuth redirect without contacting the identity provider'
  )
  const unauthorized = await post(origin, '/v1/desktop/auth/capabilities', {})
  assert.equal(unauthorized.status, 401)
  checks.push('Unauthenticated account requests are rejected')
  const requests = '/v1/server-sign-in/requests'
  const verifier = random()
  const created = await post(origin, requests, {
    clientId: 'tavro-server',
    localProfileId: 'deployment-smoke',
    codeChallengeMethod: 'S256',
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    state: random(),
    nonce: random(),
    scope: 'openid profile email offline_access',
    machineLabel: 'Deployment smoke',
    machinePlatform: 'linux'
  })
  assert.equal(created.status, 201)
  const { requestId, claimToken } = await created.json()
  const firstStop = runtime.stop()
  assert.equal(runtime.stop(), firstStop)
  await firstStop
  origin = await start()
  const pending = await post(origin, `${requests}/poll`, { requestId, claimToken })
  assert.equal(pending.status, 200)
  assert.equal((await pending.json()).status, 'pending')
  const closed = await post(origin, `${requests}/close`, { requestId, claimToken })
  assert.equal(closed.status, 200)
  checks.push('A pending host approval survives a service restart and can be cancelled')
  await runtime.stop()
  checks.push('Idempotent shutdown closes the listener and SQLite store')
  console.info(JSON.stringify({ status: 'passed', node: process.version, checks }, null, 2))
} finally {
  await runtime?.stop()
  await rm(directory, { recursive: true, force: true })
}
