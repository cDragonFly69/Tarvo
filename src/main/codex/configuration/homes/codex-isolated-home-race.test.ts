import { afterEach, expect, it, vi } from 'vitest'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syncSystemCodexResourcesIntoManagedHome } from './codex-managed-home-resources'
import { prepareTavroIsolatedCodexHomeForLaunch } from './codex-isolated-home'

const probe = vi.hoisted(() => ({
  symlinkEexistTargetSuffix: '',
  renameTargets: [] as string[]
}))

vi.mock(import('node:fs'), async (importOriginal) => {
  const actual = await importOriginal()
  const symlinkSync = ((
    source: Parameters<typeof actual.symlinkSync>[0],
    target: Parameters<typeof actual.symlinkSync>[1],
    type?: Parameters<typeof actual.symlinkSync>[2]
  ) => {
    if (
      probe.symlinkEexistTargetSuffix &&
      String(target).endsWith(probe.symlinkEexistTargetSuffix)
    ) {
      actual.symlinkSync(source, target, type)
      throw Object.assign(new Error('file already exists'), { code: 'EEXIST' })
    }
    return actual.symlinkSync(source, target, type)
  }) as typeof actual.symlinkSync
  const renameSync = ((
    oldPath: Parameters<typeof actual.renameSync>[0],
    newPath: Parameters<typeof actual.renameSync>[1]
  ) => {
    probe.renameTargets.push(String(newPath))
    return actual.renameSync(oldPath, newPath)
  }) as typeof actual.renameSync
  return {
    ...actual,
    default: { ...actual, symlinkSync, renameSync },
    symlinkSync,
    renameSync
  }
})

const tempDirs: string[] = []
afterEach(() => {
  probe.symlinkEexistTargetSuffix = ''
  probe.renameTargets = []
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
  vi.unstubAllEnvs()
})

it('accepts a concurrent identical resource symlink on EEXIST without replacing it', () => {
  const root = mkdtempSync(join(tmpdir(), 'tavro-codex-race-'))
  tempDirs.push(root)
  const sourceHome = join(root, 'source')
  const targetHome = join(root, 'target')
  mkdirSync(join(sourceHome, 'skills', 'demo'), { recursive: true })
  writeFileSync(join(sourceHome, 'skills', 'demo', 'SKILL.md'), '# demo\n')
  mkdirSync(targetHome)

  probe.symlinkEexistTargetSuffix = 'skills'
  syncSystemCodexResourcesIntoManagedHome(targetHome, sourceHome)

  const targetSkills = join(targetHome, 'skills')
  expect(lstatSync(targetSkills).isSymbolicLink()).toBe(true)
  expect(readlinkSync(targetSkills)).toBe(join(sourceHome, 'skills'))
  expect(existsSync(join(targetHome, '.tavro-resource-copies', 'skills.json'))).toBe(false)
})

it('writes the sync state file through a temporary sibling rename', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tavro-codex-state-'))
  tempDirs.push(root)
  const userData = join(root, 'user-data')
  const sourceHome = join(root, 'source')
  vi.stubEnv('TAVRO_USER_DATA_PATH', userData)
  mkdirSync(sourceHome, { recursive: true })
  writeFileSync(join(sourceHome, 'auth.json'), '{"OPENAI_API_KEY":"synthetic"}\n')
  writeFileSync(join(sourceHome, 'config.toml'), 'model = "gpt-5.4"\n')
  writeFileSync(join(sourceHome, 'version.json'), '{"latest":"0.180.0"}\n')

  await prepareTavroIsolatedCodexHomeForLaunch({ sourceCodexHome: sourceHome })

  const statePath = join(userData, 'codex-home-sync-state.json')
  expect(probe.renameTargets).toContain(statePath)
  const state = JSON.parse(readFileSync(statePath, 'utf8')) as Record<string, unknown>
  expect(state).toMatchObject({ version: 1 })
  expect(state.auth).toBeDefined()
  expect(state.config).toBeDefined()
  expect(readdirSync(userData).some((name) => name.endsWith('.tmp'))).toBe(false)
})
vi.mock('../../trust/project-trust/codex-project-trust-worker-spawn', async () => ({
  spawnCodexProjectTrustWorker: (
    await import('../../trust/project-trust/codex-project-trust-worker.test-fixture')
  ).codexProjectTrustTestWorker.factory
}))
