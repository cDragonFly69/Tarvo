const { join } = require('node:path')
const { homedir } = require('node:os')
const { strict: assert } = require('node:assert')
const { setAppEnvironment } = require('../../../../src/shared/app-lifecycle/app-environment.ts')
const {
  createNodeServiceEnvironment
} = require('../../../../src/main/backend/node-service-environment.ts')
const {
  createCodexModelCatalogProbe
} = require('../../../../src/main/codex/structured/catalog/codex-model-catalog-probe.ts')
const {
  AgentModelCatalogStore
} = require('../../../../src/main/native-chat/agent-model-catalog/agent-model-catalog-store.ts')

async function check() {
  const host = createNodeServiceEnvironment({
    getPath: () => require('node:os').tmpdir(),
    getAppPath: process.cwd,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    getCliLauncherPath: () => process.execPath
  })
  setAppEnvironment(host.environment)
  const probe = createCodexModelCatalogProbe({ resolveEnvironment: async () => process.env })
  const listing = await probe(
    { variable: 'CODEX_HOME', path: process.env.CODEX_HOME || join(homedir(), '.codex') },
    { signal: AbortSignal.timeout(25_000) }
  )
  assert.equal(listing.unavailable, undefined)
  assert.equal(listing.complete, true)
  const store = new AgentModelCatalogStore({ now: Date.now })
  const catalog = store.recordSuccess('local-check', 'codex', listing, 'discovery')
  assert.deepEqual(
    catalog.models.map((row) => row.id),
    listing.models.map((row) => row.id)
  )
  console.log('Visible models:', catalog.models.map((row) => row.id).join(', '))
  if (process.argv[2]) {
    assert.ok(catalog.models.some((row) => row.id === process.argv[2]))
  }
}

check().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
