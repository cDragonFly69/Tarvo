import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseMcpServersPaste } from '../../../src/shared/bot-tool-paste'
import {
  MCP_SERVER_CATALOG,
  mcpServerCatalogSource
} from '../../../src/shared/mcp-servers/mcp-server-catalog'
import {
  installBundledSkills,
  previewBundledSkillInstall
} from '../../../src/main/skills/bundled-skill-install/bundled-skill-installation'
import { prepareCodexRuntimeModelArgs } from '../../../src/main/codex/structured/launch/codex-runtime-model-config'

const root = await mkdtemp(join(tmpdir(), 'tavro-desktop-tools-'))
const names = ['cua-driver', 'ego-browser']
try {
  const cua = MCP_SERVER_CATALOG.find((entry) => entry.id === 'cua-driver')
  assert.ok(cua)
  for (const platform of ['darwin', 'win32', 'linux'] as const) {
    assert.deepEqual(parseMcpServersPaste(mcpServerCatalogSource(cua), platform), [
      { name: 'cua-driver', command: 'cua-driver', args: ['mcp'] }
    ])
    const command =
      platform === 'win32' ? 'C:\\Program Files\\CUA\\cua-driver.exe' : '/opt/CUA Tools/cua-driver'
    const args = ['mcp', '--socket', 'a path/含空格/$literal']
    assert.deepEqual(
      parseMcpServersPaste(mcpServerCatalogSource({ ...cua, command, args }), platform),
      [{ name: 'cua-driver', command, args }]
    )
  }
  const input = {
    destination: { scope: 'global' as const, homeDirectory: root },
    agents: [],
    stateDirectory: join(root, 'state'),
    names
  }
  const plan = await previewBundledSkillInstall(input)
  const installed = await installBundledSkills(input, plan.planDigest)
  assert.ok(installed.skills.every((skill) => skill.status === 'ran'))
  for (const name of names) {
    assert.equal(
      await readFile(join(root, '.agents', 'skills', name, 'SKILL.md'), 'utf8'),
      await readFile(join(process.cwd(), 'skills', name, 'SKILL.md'), 'utf8')
    )
  }
  const again = await previewBundledSkillInstall(input)
  assert.ok(again.skills.every((skill) => skill.ops.every((op) => op.kind === 'keep')))
  const config = 'model="sample"\nmodel_catalog_json="catalog.json"\n[agents]\nmax_threads=3\n'
  const metadata = {
    slug: 'sample',
    context_window: 500000,
    auto_compact_token_limit: 400000,
    tool_mode: 'code_mode_only',
    multi_agent_v2: true,
    default_subagent_model: 'sample-small'
  }
  await writeFile(join(root, 'config.toml'), config)
  await writeFile(join(root, 'catalog.json'), JSON.stringify({ models: [] }))
  await writeFile(join(root, 'models_cache.json'), JSON.stringify({ models: [metadata] }))
  const args = await prepareCodexRuntimeModelArgs({
    codexHome: root,
    metadataHomes: [root],
    catalogDirectory: join(root, 'catalogs'),
    args: []
  })
  const catalogArg = args.find((arg) => arg.startsWith('model_catalog_json='))
  assert.ok(catalogArg)
  const catalogPath: string = JSON.parse(catalogArg.slice('model_catalog_json='.length))
  assert.deepEqual(JSON.parse(await readFile(catalogPath, 'utf8')), { models: [metadata] })
  assert.equal(await readFile(join(root, 'config.toml'), 'utf8'), config)
  assert.ok(
    !args.some((arg) =>
      /^(agents\.|model_context_window=|model_auto_compact_token_limit=|features\.multi_agent)/.test(
        arg
      )
    )
  )
  console.log(
    JSON.stringify(
      {
        status: 'passed',
        catalogPlatforms: ['darwin', 'win32', 'linux'],
        commandPathRoundTrip: 'passed',
        skillInstallAndIdempotence: names,
        nativeMetadataPreserved: Object.keys(metadata),
        modelRequests: 0
      },
      null,
      2
    )
  )
} finally {
  await rm(root, { recursive: true, force: true })
}
