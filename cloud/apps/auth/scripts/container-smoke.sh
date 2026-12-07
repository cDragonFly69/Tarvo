#!/usr/bin/env bash
set -euo pipefail

auth_image=${1:?Pass the built Tavro auth image}
repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)
smoke_dir=$(mktemp -d)
smoke_project="tavro-auth-smoke-$$"
export AUTH_ENV_FILE="$smoke_dir/auth.env" AUTH_IMAGE="$auth_image" AUTH_HTTP_PORT=0
compose=(docker compose --project-name "$smoke_project" --file "$repo_root/cloud/deploy/auth/compose.yaml")
cleanup() {
  "${compose[@]}" down --volumes --remove-orphans >/dev/null
  rm -rf "$smoke_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

umask 077
docker run --rm --network none --entrypoint node "$auth_image" --input-type=module -e '
  import { randomBytes } from "node:crypto";
  for (const [key, value] of Object.entries({
    AUTH_ORIGIN: "https://login.example.test",
    WORKOS_CLIENT_ID: "client_container_smoke",
    WORKOS_API_KEY: randomBytes(32).toString("base64url"),
    AUTH_SESSION_KEY: randomBytes(32).toString("base64url"),
    AUTH_RELAY_ENABLED: "false",
    AUTH_CONNECTOR_ENABLED: "false",
    AUTH_WAKE_ENABLED: "false"
  })) console.log(`${key}=${value}`);
' > "$AUTH_ENV_FILE"
"${compose[@]}" config --quiet
"${compose[@]}" up --detach --no-build --wait --wait-timeout 45
"${compose[@]}" exec -T auth node src/check-deployment.mjs
"${compose[@]}" exec -T auth sh -ec 'test "$(id -u)" -ne 0; ! command -v npm; ! command -v pnpm'
"${compose[@]}" exec -T auth node --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
const origin = 'http://127.0.0.1:8080'
for (const [path, body] of [
  ['/healthz', { status: 'ok' }],
  ['/readyz', { status: 'ready' }],
  ['/v1/desktop/auth/clients/tavro-desktop', { clientId: 'tavro-desktop' }],
  ['/v1/desktop/auth/clients/tavro-server', { clientId: 'tavro-server' }],
  ['/.well-known/jwks.json', { keys: [] }]
]) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(4000) })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), body)
}
assert.throws(() => writeFileSync('/app/readonly-smoke', ''), { code: 'EROFS' })
const random = () => randomBytes(32).toString('base64url')
const response = await fetch(origin + '/v1/server-sign-in/requests', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    clientId: 'tavro-server', localProfileId: 'container-smoke',
    codeChallengeMethod: 'S256', codeChallenge: createHash('sha256').update(random()).digest('base64url'),
    state: random(), nonce: random(), scope: 'openid profile email offline_access',
    machineLabel: 'Container smoke', machinePlatform: 'linux'
  }),
  signal: AbortSignal.timeout(4000)
})
assert.equal(response.status, 201)
const { requestId, claimToken } = await response.json()
writeFileSync('/var/lib/tavro-auth/smoke-claim.json', JSON.stringify({ requestId, claimToken }), { mode: 0o600 })
console.log('PASS: nonroot, read-only runtime, readiness, clients and persistent approval creation')
NODE

container_id=$("${compose[@]}" ps --quiet auth)
"${compose[@]}" stop --timeout 15 auth
test "$(docker inspect --format '{{.State.ExitCode}}' "$container_id")" = 0
"${compose[@]}" up --detach --no-build --force-recreate --wait --wait-timeout 45
"${compose[@]}" exec -T auth node --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import { readFileSync, unlinkSync } from 'node:fs'
const claim = readFileSync('/var/lib/tavro-auth/smoke-claim.json', 'utf8')
for (const action of ['poll', 'close']) {
  const response = await fetch('http://127.0.0.1:8080/v1/server-sign-in/requests/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: claim,
    signal: AbortSignal.timeout(4000)
  })
  assert.equal(response.status, 200)
  if (action === 'poll') assert.equal((await response.json()).status, 'pending')
}
unlinkSync('/var/lib/tavro-auth/smoke-claim.json')
console.log('PASS: approval persisted across container replacement; claim can be cancelled')
NODE
container_id=$("${compose[@]}" ps --quiet auth)
"${compose[@]}" stop --timeout 15 auth
test "$(docker inspect --format '{{.State.ExitCode}}' "$container_id")" = 0
printf '%s\n' 'PASS: SIGTERM exits cleanly; temporary containers and volume are removed on exit'
