import { afterEach, beforeEach, expect, test } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { syncSystemConfigIntoManagedCodexHome } from './codex-config-mirror'
import { extractOrdinaryCodexSettings } from '../toml/config-toml-runtime-owned-sections'
import {
  applyManagedCodexOAuthConfig,
  stripManagedCodexOAuthConfig
} from './codex-managed-oauth-config'
import {
  applyCodexSharedSqliteHome,
  CODEX_SHARED_SQLITE_HOME_MARKER,
  readCodexSharedSqliteHome
} from '../toml/config-toml-shared-sqlite-home'

let root: string
let systemHome: string
let runtimeHome: string
const source =
  'model = \'original-model\' # preserve promotion baseline\nmodel_provider="custom"\nforced_login_method="api"\ncli_auth_credentials_store="keyring"\nopenai_base_url="https://fixture.invalid/v1"\nforced_chatgpt_workspace_id="required-workspace"\n[model_providers.custom]\nname="Fixture API"\nbase_url="https://fixture.invalid/v1"\nwire_api="responses"\n'

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'codex-oauth-mirror-'))
  systemHome = join(root, 'system')
  runtimeHome = join(root, 'moved-account-home')
  mkdirSync(systemHome)
  mkdirSync(runtimeHome)
  writeFileSync(join(systemHome, 'config.toml'), source)
  writeFileSync(join(runtimeHome, '.tavro-managed-home-linked'), 'account-1\n')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('repeated mirrors preserve account OAuth, system API config, history markers and ordinary setting promotion', () => {
  const homes = { systemHomePath: systemHome, runtimeHomePath: runtimeHome }
  expect(syncSystemConfigIntoManagedCodexHome(homes)).toBe(true)
  const file = join(runtimeHome, 'config.toml')
  let runtime = readFileSync(file, 'utf8')
  expect(parse(runtime)).toMatchObject({
    model_provider: 'openai',
    cli_auth_credentials_store: 'file',
    forced_chatgpt_workspace_id: 'required-workspace'
  })
  expect(parse(runtime)).not.toHaveProperty('openai_base_url')
  expect(parse(runtime)).not.toHaveProperty('forced_login_method')
  expect(runtime).toContain("model = 'original-model' # preserve promotion baseline")
  writeFileSync(file, applyCodexSharedSqliteHome(runtime, systemHome))
  expect(syncSystemConfigIntoManagedCodexHome(homes)).toBe(true)
  runtime = readFileSync(file, 'utf8')
  expect(runtime).toContain(CODEX_SHARED_SQLITE_HOME_MARKER)
  expect(readFileSync(join(systemHome, 'config.toml'), 'utf8')).toBe(source)
  expect(syncSystemConfigIntoManagedCodexHome(homes)).toBe(true)
  expect(readFileSync(file, 'utf8')).toBe(runtime)
  writeFileSync(file, runtime.replace("'original-model'", "'changed-model'"))
  expect(syncSystemConfigIntoManagedCodexHome(homes)).toBe(true)
  expect(readFileSync(join(systemHome, 'config.toml'), 'utf8')).toBe(
    source.replace("'original-model'", "'changed-model'")
  )
  expect(parse(readFileSync(file, 'utf8')).model_provider).toBe('openai')
})

test('migrates the persisted Orca sqlite marker to the Tavro marker', () => {
  const legacyHome = join(root, 'legacy-store')
  const nextHome = join(root, 'tavro-store')
  const legacy = `sqlite_home = ${JSON.stringify(legacyHome)} # orca: Codex history shared across accounts\n`
  expect(readCodexSharedSqliteHome(legacy)).toBe(legacyHome)
  const migrated = applyCodexSharedSqliteHome(legacy, nextHome)
  expect(migrated).toContain(CODEX_SHARED_SQLITE_HOME_MARKER)
  expect(migrated).not.toContain('# orca:')
  expect(readCodexSharedSqliteHome(migrated)).toBe(nextHome)
})

test.each([
  'profiles={ work={model_provider="custom",model="profile-model"} }\n',
  'profiles.work.model_provider="custom"\nprofiles.work.model="profile-model"\n',
  '[profiles."work"]\n"model_provider"="""custom"""\nmodel="profile-model"\n'
])('profile providers cannot override an account identity: %s', (profiles) => {
  const config = `"model_provider"='''custom'''\nprofile="work"\n${profiles}`
  const runtime = applyManagedCodexOAuthConfig(config)
  expect(parse(runtime)).toMatchObject({
    model_provider: 'openai',
    profile: 'work',
    profiles: { work: { model_provider: 'openai', model: 'profile-model' } }
  })
  expect(applyManagedCodexOAuthConfig(runtime)).toBe(runtime)
  expect(parse(stripManagedCodexOAuthConfig(runtime))).toEqual({
    profile: 'work',
    profiles: { work: { model: 'profile-model' } }
  })
})

test('a missing system config cannot receive account authentication defaults through promotion', () => {
  const homes = { systemHomePath: systemHome, runtimeHomePath: runtimeHome }
  expect(syncSystemConfigIntoManagedCodexHome(homes)).toBe(true)
  const file = join(runtimeHome, 'config.toml')
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n[plugins."fixture@market"]\nenabled=true\n`)
  rmSync(join(systemHome, 'config.toml'))
  expect(syncSystemConfigIntoManagedCodexHome(homes)).toBe(true)
  expect(existsSync(join(systemHome, 'config.toml'))).toBe(false)
  const promoted = parse(extractOrdinaryCodexSettings(readFileSync(file, 'utf8'), true))
  expect(promoted).not.toHaveProperty('model_provider')
  expect(promoted).not.toHaveProperty('forced_login_method')
  expect(promoted).not.toHaveProperty('cli_auth_credentials_store')
  expect(promoted).not.toHaveProperty('sqlite_home')
  expect(promoted).toMatchObject({ plugins: { 'fixture@market': { enabled: true } } })
})

test('the system-default mirror keeps the custom API route', () => {
  rmSync(join(runtimeHome, '.tavro-managed-home-linked'))
  expect(
    syncSystemConfigIntoManagedCodexHome({
      systemHomePath: systemHome,
      runtimeHomePath: runtimeHome
    })
  ).toBe(true)
  expect(parse(readFileSync(join(runtimeHome, 'config.toml'), 'utf8'))).toMatchObject({
    model_provider: 'custom',
    forced_login_method: 'api',
    cli_auth_credentials_store: 'keyring'
  })
  expect(readFileSync(join(systemHome, 'config.toml'), 'utf8')).toBe(source)
})

test('malformed auth configuration fails without printing its contents', () => {
  expect(() => applyManagedCodexOAuthConfig('model_provider = "synthetic-secret')).toThrow(
    'Managed Codex account config is not valid TOML.'
  )
})
