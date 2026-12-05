import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assertHarnessBundle,
  checkDshPurgeGate,
  desktopAiBases,
  dshPurgeEntryVisible,
  DshPurgeGateError,
  hostLooksLikeDsh,
  isSealedDesktopHost,
  resolvePkgRoot
} from './dsh-purge-gate'

const ON = { dshPurgeEnabled: true }
const OFF = { dshPurgeEnabled: false }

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

  it('拒绝时抛出带 code 的错误，不带能力降级路径', () => {
    const error = new DshPurgeGateError('not_dsh_session')
    expect(error.code).toBe('not_dsh_session')
    expect(error.message).toContain('DeepSeek Harness')
  })
})

describe('dshPurgeEntryVisible', () => {
  it('只有打开 + dsh 才显示入口', () => {
    expect(dshPurgeEntryVisible(ON, 'dsh')).toBe(true)
    expect(dshPurgeEntryVisible(ON, 'claude')).toBe(false)
    expect(dshPurgeEntryVisible(OFF, 'dsh')).toBe(false)
    expect(dshPurgeEntryVisible({}, 'dsh')).toBe(false)
  })
})

/** 每个 profile 都可能装一份，包根必须从 DSH_HOME 推，不能再写死某台机器的 home。 */
describe('resolvePkgRoot', () => {
  let dshHome = ''
  const previous = process.env.DSH_HOME

  beforeEach(() => {
    dshHome = mkdtempSync(path.join(tmpdir(), 'dsh-purge-home-'))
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

  it('从 profile 的 node_modules 里找到包根，desktop 优先', () => {
    installProfile('acp')
    const desktop = installProfile('desktop')
    expect(resolvePkgRoot({})).toBe(desktop)
  })

  it('只有别的 profile 装了也能找到', () => {
    const acp = installProfile('acp')
    expect(resolvePkgRoot({})).toBe(acp)
  })

  it('显式配置无效时回落到探测，不会把假路径当包根', () => {
    installProfile('desktop')
    const found = resolvePkgRoot({ dshPurgePkgRoot: '/definitely/not/here' })
    expect(found).not.toBe('/definitely/not/here')
    expect(found?.endsWith('dsh-purge')).toBe(true)
  })
})

/** 未解包的宿主只以 app.asar 存在；跟着 asar 进目录 existsSync 必假，所以只能靠 bundle 自证。 */
describe('desktop host detection', () => {
  let bundle = ''
  const previous = process.env.DSH_DESKTOP_INSTALL

  beforeEach(() => {
    const root = mkdtempSync(path.join(tmpdir(), 'dsh-bundle-'))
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

  it('asar 路径本身读不到，但 bundle 能证明这是 Harness', () => {
    const { sealed } = desktopAiBases(bundle)
    expect(hostLooksLikeDsh(sealed)).toBe(true)
    expect(isSealedDesktopHost(sealed)).toBe(true)
  })

  it('解包出 app/ 之后不再算封包', () => {
    const { unpacked } = desktopAiBases(bundle)
    mkdirSync(path.join(unpacked, 'dsh-system-prompt', 'lib'), { recursive: true })
    writeFileSync(path.join(unpacked, 'dsh-system-prompt', 'lib', 'index.js'), 'x\n')
    expect(hostLooksLikeDsh(unpacked)).toBe(true)
    expect(isSealedDesktopHost(unpacked)).toBe(false)
  })

  it('无关的 @deepseek-ai 源码树不会被当成 Harness', () => {
    const stray = mkdtempSync(path.join(tmpdir(), 'stray-base-'))
    expect(hostLooksLikeDsh(stray)).toBe(false)
  })
})

/** 破甲只允许落在官方安装位里的 Harness，别的 @deepseek-ai 树一律拒。 */
describe('assertHarnessBundle', () => {
  let bundle = ''
  const previous = process.env.DSH_DESKTOP_INSTALL

  beforeEach(() => {
    const root = mkdtempSync(path.join(tmpdir(), 'dsh-assert-'))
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

  it('认官方安装位里的 bundle，并返回它', () => {
    const { sealed } = desktopAiBases(bundle)
    expect(assertHarnessBundle(sealed)).toBe(bundle)
  })

  it('别的 @deepseek-ai 树被拒', () => {
    const stray = mkdtempSync(path.join(tmpdir(), 'stray-assert-'))
    expect(() => assertHarnessBundle(path.join(stray, '@deepseek-ai'))).toThrow()
  })

  it('不在候选位里的 .app 也被拒', () => {
    const other = mkdtempSync(path.join(tmpdir(), 'other-'))
    const fake = path.join(other, 'Other.app')
    mkdirSync(path.join(fake, 'Contents', 'Resources'), { recursive: true })
    expect(() => assertHarnessBundle(path.join(fake, 'Contents', 'Resources', 'app'))).toThrow()
  })
})

describe('runDshPurgeCli', () => {
  it('以 node 模式起子进程，不会撞单实例锁', async () => {
    const { runDshPurgeCli, resolvePkgRoot: resolveRoot } = await import('./dsh-purge-gate')
    if (!resolveRoot({})) {
      return
    } // 这台机器没装 dsh-purge 就跳过
    const result = await runDshPurgeCli({}, '--status')
    // 单实例锁失败时的原文，出现即表示又把 Tavro 当 node 用错了。
    expect(result.output).not.toContain('single-instance')
    expect(result.output).not.toContain('Another Tavro instance')
    expect(result.ok).toBe(true)
    expect(result.output).toContain('dsh-purge')
  }, 30_000)
})
