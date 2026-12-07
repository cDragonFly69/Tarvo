import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { deployment } from '../src/deployment.mjs'

test('production rejects unsafe origins, ephemeral storage and incomplete cloud credentials before opening a database', () => {
  const env = {
    NODE_ENV: 'production',
    AUTH_ORIGIN: 'https://login.example.test',
    AUTH_DATABASE_PATH: join(tmpdir(), 'tavro-deployment-test', 'auth.sqlite'),
    WORKOS_CLIENT_ID: 'client_test',
    WORKOS_API_KEY: randomBytes(32).toString('base64url'),
    AUTH_SESSION_KEY: randomBytes(32).toString('base64url')
  }
  const config = deployment(env)
  assert.equal(config.hostname, '127.0.0.1')
  assert.equal(config.cloudTokens.signing, null)
  for (const [change, error] of [
    [{ AUTH_ORIGIN: 'http://login.example.test' }, /HTTPS/],
    [{ AUTH_ORIGIN: 'https://auth.orca.dev' }, /HTTPS/],
    [{ AUTH_ORIGIN: 'https://user:password@login.example.test' }, /HTTPS/],
    [{ AUTH_ORIGIN: 'https://login.example.test/path' }, /HTTPS/],
    [{ AUTH_DATABASE_PATH: ':memory:' }, /persistent/],
    [{ AUTH_DATABASE_PATH: 'auth.sqlite' }, /absolute/],
    [{ AUTH_SESSION_KEY: 'short' }, /32 bytes/],
    [{ AUTH_SESSION_KEY: env.WORKOS_API_KEY }, /separate/],
    [{ AUTH_BIND_HOST: 'https://login.example.test' }, /IP address/],
    [{ PORT: '65536' }, /PORT/],
    [{ AUTH_RELAY_ENABLED: 'true' }, /AUTH_SIGNING_PRIVATE_KEY/],
    [{ AUTH_RELAY_ENABLED: 'yes' }, /true or false/],
    [{ AUTH_WAKE_ENABLED: 'true' }, /connector/],
    [{ AUTH_CONSOLE_ORIGIN: 'https://console.example.test' }, /both AUTH_CONSOLE/],
    [
      {
        AUTH_CONSOLE_ORIGIN: env.AUTH_ORIGIN,
        AUTH_CONSOLE_SECRET: randomBytes(32).toString('base64url')
      },
      /distinct console/
    ]
  ]) {
    assert.throws(() => deployment({ ...env, ...change }), error)
  }
  assert.equal(
    deployment({ ...env, NODE_ENV: 'test', AUTH_DATABASE_PATH: ':memory:' }).filename,
    ':memory:'
  )
})
