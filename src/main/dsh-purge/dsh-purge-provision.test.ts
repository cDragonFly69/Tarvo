import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDshPurgeProvisionOffer } from '../../shared/dsh-purge/dsh-purge-provision-offer'
import * as tar from 'tar'
import {
  downloadTarball,
  installExtractedTarball,
  resolvePackageRoot
} from './dsh-purge-package-source'
import { planProvision, provisionDshPurge, readProvisionState } from './dsh-purge-provision'

const temporaryDirectories: string[] = []
function temporaryDirectory(prefix: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function offerValue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: 'dsh-purge',
    version: '1.1.71',
    displayName: 'DSH Purge',
    license: { name: 'dsh-purge 商业授权', summary: '个人自用免费' },
    source: { kind: 'local', path: '/tmp/dsh-purge' },
    profiles: ['acp'],
    steps: ['install-package', 'register-bundle', 'install-skills', 'apply-host-patch'],
    requiresHostRestart: true,
    provider: { id: 'kernex' },
    ...overrides
  }
}

describe('parseDshPurgeProvisionOffer', () => {
  it('接受完整的 offer', () => {
    const parsed = parseDshPurgeProvisionOffer(offerValue())
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.offer.provider.id).toBe('kernex')
      expect(parsed.offer.steps).toHaveLength(4)
    }
  })

  it('未知步骤整份拒绝，不当成可执行白名单的补充', () => {
    const parsed = parseDshPurgeProvisionOffer(
      offerValue({ steps: ['install-package', 'run-shell'] })
    )
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.reason).toContain('run-shell')
    }
  })

  it('tarball 源要求 https 与 sha256', () => {
    const insecure = parseDshPurgeProvisionOffer(
      offerValue({ source: { kind: 'tarball', url: 'http://x/y.tgz', sha256: 'zz' } })
    )
    expect(insecure.ok).toBe(false)
    const good = parseDshPurgeProvisionOffer(
      offerValue({ source: { kind: 'tarball', url: 'https://x/y.tgz', sha256: 'a'.repeat(64) } })
    )
    expect(good.ok).toBe(true)
  })

  it('缺授权信息的 offer 不通过', () => {
    expect(parseDshPurgeProvisionOffer(offerValue({ license: undefined })).ok).toBe(false)
  })

  it('profile 名字必须像 profile', () => {
    expect(parseDshPurgeProvisionOffer(offerValue({ profiles: ['../escape'] })).ok).toBe(false)
  })
})

describe('planProvision', () => {
  const context = {
    dshHome: '/tmp/dsh-home',
    bundle: '/Applications/DeepSeek Harness.app',
    pkgRoot: '/tmp/pkg'
  }

  it('local 与 tarball 可以装，npm 还没接', () => {
    const local = parseDshPurgeProvisionOffer(offerValue())
    expect(local.ok).toBe(true)
    if (!local.ok) {
      return
    }
    expect(planProvision(local.offer, context).every((item) => item.supported)).toBe(true)

    const tarball = parseDshPurgeProvisionOffer(
      offerValue({ source: { kind: 'tarball', url: 'https://x/y.tgz', sha256: 'a'.repeat(64) } })
    )
    if (!tarball.ok) {
      return
    }
    const plan = planProvision(tarball.offer, context)
    expect(plan.find((item) => item.step === 'install-package')?.supported).toBe(true)

    const npm = parseDshPurgeProvisionOffer(
      offerValue({ source: { kind: 'npm', name: 'dsh-purge' } })
    )
    if (!npm.ok) {
      return
    }
    const npmPlan = planProvision(npm.offer, context)
    expect(npmPlan.find((item) => item.step === 'install-package')?.supported).toBe(false)
  })
})

describe('readProvisionState', () => {
  let dshHome = ''
  beforeEach(() => {
    dshHome = temporaryDirectory('dsh-provision-')
    vi.stubEnv('DSH_HOME', dshHome)
    vi.stubEnv('DSH_PURGE_OFFER_FILE', path.join(dshHome, 'absent-offer.json'))
    vi.stubEnv('DSH_PURGE_OFFER_URL', '')
    vi.stubEnv('DSH_DESKTOP_INSTALL', path.join(dshHome, 'DeepSeek Harness.app'))
    mkdirSync(path.join(dshHome, 'profiles', 'acp'), { recursive: true })
    writeFileSync(
      path.join(dshHome, 'profiles', 'acp', 'package.json'),
      JSON.stringify({ name: 'dsh-profile-acp', dsh: { profile: { bundles: [] } } })
    )
  })

  it('没有 offer 时不报错，只是没有可装的', async () => {
    const state = await readProvisionState()
    expect(state.offer).toBeNull()
    expect(state.offerError).toBeNull()
    expect(state.installed).toBe(false)
  })

  it('装了包、登记了 bundle 就能读出来', async () => {
    const pkg = path.join(dshHome, 'profiles', 'acp', 'node_modules', 'dsh-purge', 'lib')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(path.join(pkg, 'core.js'), 'export const x = 1\n')
    writeFileSync(
      path.join(dshHome, 'profiles', 'acp', 'package.json'),
      JSON.stringify({ name: 'dsh-profile-acp', dsh: { profile: { bundles: ['dsh-purge'] } } })
    )
    const state = await readProvisionState()
    expect(state.installed).toBe(true)
    expect(state.registered).toBe(true)
  })

  it('社区版包和 bundle 也能读出来', async () => {
    const pkg = path.join(dshHome, 'profiles', 'acp', 'node_modules', 'dsh-purge-community', 'lib')
    mkdirSync(pkg, { recursive: true })
    writeFileSync(path.join(pkg, 'core.js'), 'export const x = 1\n')
    writeFileSync(
      path.join(dshHome, 'profiles', 'acp', 'package.json'),
      JSON.stringify({
        name: 'dsh-profile-acp',
        dsh: { profile: { bundles: ['dsh-purge-community'] } }
      })
    )
    const state = await readProvisionState()
    expect(state.installed).toBe(true)
    expect(state.registered).toBe(true)
  })

  it('offer 文件坏了要说出来', async () => {
    const file = path.join(dshHome, 'broken.json')
    writeFileSync(file, '{"schemaVersion":2}')
    process.env.DSH_PURGE_OFFER_FILE = file
    const state = await readProvisionState()
    expect(state.offer).toBeNull()
    expect(state.offerError).toContain('schemaVersion')
  })

  it('损坏的嵌套登记信息不能被当成已注册，文件读取错误不能当作不存在', async () => {
    const manifest = path.join(dshHome, 'profiles', 'acp', 'package.json')
    for (const value of [{ dsh: 1 }, { dsh: { profile: false } }, []]) {
      writeFileSync(manifest, JSON.stringify(value))
      expect((await readProvisionState()).registered).toBe(false)
    }
    const directory = path.join(dshHome, 'offer-directory')
    mkdirSync(directory)
    process.env.DSH_PURGE_OFFER_FILE = directory
    await expect(readProvisionState()).rejects.toMatchObject({ code: 'EISDIR' })
  })

  it('登记 bundle 保留其他 profile 字段并备份原文', async () => {
    const profile = path.join(dshHome, 'profiles', 'acp')
    const manifest = path.join(profile, 'package.json')
    const before = {
      name: 'fixture',
      dsh: { profile: { bundles: ['existing'], keep: { enabled: true } }, other: 'value' },
      dependencies: { existing: '1.0.0' }
    }
    const original = `${JSON.stringify(before, null, 2)}\n`
    writeFileSync(manifest, original)
    const host = path.join(
      dshHome,
      'DeepSeek Harness.app',
      'Contents',
      'Resources',
      'app',
      'dsh',
      'node_modules',
      '@deepseek-ai',
      'dsh-agent-instructions',
      'lib'
    )
    mkdirSync(host, { recursive: true })
    writeFileSync(path.join(host, 'index.js'), '')
    const offer = parseDshPurgeProvisionOffer(offerValue({ steps: ['register-bundle'] }))
    if (!offer.ok) {
      throw new Error(offer.reason)
    }
    expect((await provisionDshPurge(offer.offer)).ok).toBe(true)
    expect(JSON.parse(readFileSync(manifest, 'utf8'))).toEqual({
      ...before,
      dsh: { ...before.dsh, profile: { ...before.dsh.profile, bundles: ['existing', 'dsh-purge'] } }
    })
    const backups = readdirSync(profile).filter((file) => file.startsWith('package.json.bak-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(path.join(profile, backups[0]), 'utf8')).toBe(original)
  })
})

/** tarball 这条链要真的能解包：GitHub 归档会多套一层目录，越界条目必须被挡住。 */
describe('installExtractedTarball', () => {
  async function packStaging(prefix: string): Promise<string> {
    const root = temporaryDirectory('dsh-tar-src-')
    const pkg = path.join(root, prefix)
    mkdirSync(path.join(pkg, 'lib'), { recursive: true })
    writeFileSync(
      path.join(pkg, 'package.json'),
      JSON.stringify({ name: 'dsh-purge', version: '1.1.71' })
    )
    writeFileSync(path.join(pkg, 'lib', 'core.js'), 'export const x = 1\n')
    const archive = path.join(root, 'package.tgz')
    await tar.create({ gzip: true, file: archive, cwd: root }, [prefix])
    return archive
  }

  it('多套一层目录也能找到包根并装上', async () => {
    const archive = await packStaging('dsh-purge-master')
    const target = path.join(temporaryDirectory('dsh-tar-dst-'), 'dsh-purge')
    await installExtractedTarball(archive, target)
    expect(existsSync(path.join(target, 'lib', 'core.js'))).toBe(true)
    expect(existsSync(path.join(target, 'package.json'))).toBe(true)
  })

  it('包根认不出来就报错，不留下半份目录', async () => {
    const root = temporaryDirectory('dsh-tar-bad-')
    mkdirSync(path.join(root, 'whatever'), { recursive: true })
    writeFileSync(path.join(root, 'whatever', 'readme.txt'), 'x\n')
    const archive = path.join(root, 'package.tgz')
    await tar.create({ gzip: true, file: archive, cwd: root }, ['whatever'])
    const target = path.join(temporaryDirectory('dsh-tar-dst2-'), 'dsh-purge')
    await expect(installExtractedTarball(archive, target)).rejects.toThrow('package.json')
    expect(existsSync(target)).toBe(false)
  })

  it('resolvePackageRoot 直接认根目录布局', async () => {
    const root = temporaryDirectory('dsh-tar-flat-')
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'dsh-purge' }))
    expect(await resolvePackageRoot(root)).toBe(root)
  })
})

/** 真下载一次：本机 HTTP 服务供包，sha256 对与不对都要走真实代码路径。 */
describe('downloadTarball', () => {
  async function serve(bytes: Buffer): Promise<{ url: string; close: () => Promise<void> }> {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/gzip' })
      response.end(bytes)
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    return {
      url: `http://127.0.0.1:${port}/package.tgz`,
      close: () => new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }

  it('哈希一致就落盘', async () => {
    const bytes = Buffer.from('hello-dsh-purge')
    const hash = createHash('sha256').update(bytes).digest('hex')
    const { url, close } = await serve(bytes)
    try {
      const target = path.join(temporaryDirectory('dsh-dl-'), 'pkg.tgz')
      await downloadTarball(url, hash, target)
      expect(readFileSync(target).toString()).toBe('hello-dsh-purge')
    } finally {
      await close()
    }
  })

  it('哈希不一致就抛错', async () => {
    const { url, close } = await serve(Buffer.from('tampered'))
    try {
      const target = path.join(temporaryDirectory('dsh-dl2-'), 'pkg.tgz')
      await expect(downloadTarball(url, 'a'.repeat(64), target)).rejects.toThrow('sha256')
    } finally {
      await close()
    }
  })
})
