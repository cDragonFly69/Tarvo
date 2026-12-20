import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assertHarnessBundle,
  checkDshPurgeGate,
  desktopAiBases,
  hostLooksLikeDsh,
  isSealedDesktopHost,
  resolvePkgRoot
} from './dsh-purge-gate'

const ON = { dshPurgeEnabled: true }
const OFF = { dshPurgeEnabled: false }
const directories: string[] = []

function temporaryDirectory(prefix: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), prefix))
  directories.push(directory)
  return directory
}

beforeEach(() => {
  vi.stubEnv('DSH_PURGE_PKG_ROOT', '')
})

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
  vi.unstubAllEnvs()
})

describe('checkDshPurgeGate', () => {
  it('放行打开的 DeepSeek Harness 会话', () => {
    expect(checkDshPurgeGate(ON, { agent: 'dsh', surface: 'dsh' })).toEqual({ allowed: true })
    expect(checkDshPurgeGate(ON, { agent: 'dsh' })).toEqual({ allowed: true })
  })

  it('开关关着就拒，跟 agent 无关', () => {
    expect(checkDshPurgeGate(OFF, { agent: 'dsh' })).toEqual({
      allowed: false,
      reason: 'disabled'
    })
    expect(checkDshPurgeGate(undefined, { agent: 'dsh' })).toEqual({
      allowed: false,
      reason: 'disabled'
    })
  })

  it('别的智能体一律拒，即便开关是开的', () => {
    for (const agent of [
      'claude',
      'codex',
      'gemini',
      'antigravity',
      'omp',
      'opencode',
      undefined
    ]) {
      expect(checkDshPurgeGate(ON, { agent, surface: agent })).toEqual({
        allowed: false,
        reason: 'not_dsh_session'
      })
    }
  })

  it('agent 冒充 dsh 但 surface 不是 dsh 也拒', () => {
    expect(checkDshPurgeGate(ON, { agent: 'dsh', surface: 'claude' })).toEqual({
      allowed: false,
      reason: 'not_dsh_session'
    })
  })
})

/** 每个 profile 都可能装一份，包根必须从 DSH_HOME 推，不能再写死某台机器的 home。 */
describe('resolvePkgRoot', () => {
  let dshHome = ''
  const previous = process.env.DSH_HOME

  beforeEach(() => {
    dshHome = temporaryDirectory('dsh-purge-home-')
    process.env.DSH_HOME = dshHome
  })

  afterEach(() => {
    if (previous === undefined) {
      delete process.env.DSH_HOME
    } else {
      process.env.DSH_HOME = previous
    }
  })

  function installProfile(profile: string): string {
    const root = path.join(dshHome, 'profiles', profile, 'node_modules', 'dsh-purge')
    mkdirSync(path.join(root, 'lib'), { recursive: true })
    mkdirSync(path.join(root, 'bin'), { recursive: true })
    writeFileSync(path.join(root, 'lib', 'core.js'), 'export const x = 1\n')
    writeFileSync(path.join(root, 'bin', 'dsh-purge.js'), '#!/usr/bin/env node\n')
    return root
  }

  it('从 profile 的 node_modules 里找到包根，desktop 优先', async () => {
    installProfile('acp')
    const desktop = installProfile('desktop')
    expect(await resolvePkgRoot({})).toBe(desktop)
  })

  it('只有别的 profile 装了也能找到', async () => {
    const acp = installProfile('acp')
    expect(await resolvePkgRoot({})).toBe(acp)
  })

  it('显式配置无效时回落到探测，不会把假路径当包根', async () => {
    installProfile('desktop')
    const found = await resolvePkgRoot({ dshPurgePkgRoot: path.join(dshHome, 'absent') })
    expect(found).not.toBe('/definitely/not/here')
    expect(found?.endsWith('dsh-purge')).toBe(true)
  })

  it('社区版 dsh-purge-community 优先于旧版 dsh-purge', async () => {
    installProfile('desktop')
    const community = path.join(dshHome, 'profiles', 'acp', 'node_modules', 'dsh-purge-community')
    mkdirSync(path.join(community, 'lib'), { recursive: true })
    mkdirSync(path.join(community, 'bin'), { recursive: true })
    writeFileSync(path.join(community, 'lib', 'core.js'), 'export const x = 1\n')
    writeFileSync(path.join(community, 'bin', 'dsh-purge.js'), '#!/usr/bin/env node\n')
    expect(await resolvePkgRoot({})).toBe(community)
  })
})

/** 未解包的宿主只以 app.asar 存在；跟着 asar 进目录 existsSync 必假，所以只能靠 bundle 自证。 */
describe('desktop host detection', () => {
  let bundle = ''
  const previous = process.env.DSH_DESKTOP_INSTALL

  beforeEach(() => {
    const root = temporaryDirectory('dsh-bundle-')
    bundle = path.join(root, 'DeepSeek Harness.app')
    const resources = path.join(bundle, 'Contents', 'Resources')
    mkdirSync(resources, { recursive: true })
    writeFileSync(path.join(resources, 'app.asar'), 'sealed')
    process.env.DSH_DESKTOP_INSTALL = bundle
  })

  afterEach(() => {
    if (previous === undefined) {
      delete process.env.DSH_DESKTOP_INSTALL
    } else {
      process.env.DSH_DESKTOP_INSTALL = previous
    }
  })

  it('asar 路径本身读不到，但 bundle 能证明这是 Harness', async () => {
    const { sealed } = desktopAiBases(bundle)
    expect(await hostLooksLikeDsh(sealed)).toBe(true)
    expect(await isSealedDesktopHost(sealed)).toBe(true)
  })

  it('解包出 app/ 之后不再算封包', async () => {
    const { unpacked } = desktopAiBases(bundle)
    mkdirSync(path.join(unpacked, 'dsh-system-prompt', 'lib'), { recursive: true })
    writeFileSync(path.join(unpacked, 'dsh-system-prompt', 'lib', 'index.js'), 'x\n')
    expect(await hostLooksLikeDsh(unpacked)).toBe(true)
    expect(await isSealedDesktopHost(unpacked)).toBe(false)
  })

  it('无关的 @deepseek-ai 源码树不会被当成 Harness', async () => {
    const stray = temporaryDirectory('stray-base-')
    expect(await hostLooksLikeDsh(stray)).toBe(false)
  })
})

/** 破甲只允许落在官方安装位里的 Harness，别的 @deepseek-ai 树一律拒。 */
describe('assertHarnessBundle', () => {
  let bundle = ''
  const previous = process.env.DSH_DESKTOP_INSTALL

  beforeEach(() => {
    const root = temporaryDirectory('dsh-assert-')
    bundle = path.join(root, 'DeepSeek Harness.app')
    const resources = path.join(bundle, 'Contents', 'Resources')
    mkdirSync(resources, { recursive: true })
    writeFileSync(path.join(resources, 'app.asar'), 'sealed')
    process.env.DSH_DESKTOP_INSTALL = bundle
  })

  afterEach(() => {
    if (previous === undefined) {
      delete process.env.DSH_DESKTOP_INSTALL
    } else {
      process.env.DSH_DESKTOP_INSTALL = previous
    }
  })

  it('认官方安装位里的 bundle，并返回它', async () => {
    const { sealed } = desktopAiBases(bundle)
    expect(await assertHarnessBundle(sealed)).toBe(bundle)
  })

  it('别的 @deepseek-ai 树被拒', async () => {
    const stray = temporaryDirectory('stray-assert-')
    await expect(assertHarnessBundle(path.join(stray, '@deepseek-ai'))).rejects.toThrow()
  })

  it('不在候选位里的 .app 也被拒', async () => {
    const other = temporaryDirectory('other-')
    const fake = path.join(other, 'Other.app')
    mkdirSync(path.join(fake, 'Contents', 'Resources'), { recursive: true })
    await expect(
      assertHarnessBundle(path.join(fake, 'Contents', 'Resources', 'app'))
    ).rejects.toThrow()
  })
})
