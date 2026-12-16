import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { pinnedNodeRuntimeAsset } from '../../../../src/shared/node-runtime/node-runtime-pin.ts'
import {
  TAVROD_MOBILE_WEB_MANIFEST,
  TAVROD_NODE_RUNTIME_MARKER_FILENAME,
  TAVROD_SERVER_TARGET_FILENAME,
  TAVROD_TEMPLATE_MANIFEST_FILENAME,
  TAVROD_TEMPLATE_TARGETS_DIR,
  tavrodTemplateCommonFilenames,
  tavrodTemplateTargetFilenames
} from '../../../../src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts'
import { TAVROD_TEMPLATE_TARGETS } from '../../../../src/shared/node-runtime/node-runtime-pin.ts'
import {
  parseLocalTavrodTargets,
  prepareLocalTavrodTemplate,
  TAVROD_LOCAL_TARGETS_ENV,
  TAVROD_TEMPLATE_LOCAL_TARGETS_FILENAME,
  TAVROD_TEMPLATE_SOURCE_ENV
} from './local-tavrod-template-provisioning.mjs'

const require = createRequire(import.meta.url)
const { assertTavrodTemplateBuilt } = require('./packaged-tavrod-template.cjs')

const PAGE_ASSETS = ['out/mobile-web/index.html']
const SUBSET = ['linux-x64-glibc', 'darwin-arm64']
const temporaryDirs = []

afterEach(() => {
  for (const dir of temporaryDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function temporaryRoot() {
  const root = mkdtempSync(join(tmpdir(), 'tavrod-local-template-'))
  temporaryDirs.push(root)
  return root
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function write(path, contents) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, contents)
}

function commonContents(filename) {
  if (filename === TAVROD_MOBILE_WEB_MANIFEST) {
    return JSON.stringify({ assets: [{ path: 'index.html' }] })
  }
  return filename
}

function targetContents(target, filename) {
  if (filename === TAVROD_SERVER_TARGET_FILENAME) {
    return `${target}\n`
  }
  if (filename === TAVROD_NODE_RUNTIME_MARKER_FILENAME) {
    return `${pinnedNodeRuntimeAsset(target).executableSha256}\n`
  }
  return `${target}:${filename}`
}

function writeFullTemplate(templateDir, targets = TAVROD_TEMPLATE_TARGETS) {
  const commonSha256 = {}
  for (const filename of tavrodTemplateCommonFilenames(PAGE_ASSETS)) {
    write(join(templateDir, filename), commonContents(filename))
    commonSha256[filename] = sha256(join(templateDir, filename))
  }
  const manifestTargets = {}
  for (const target of targets) {
    const targetDir = join(templateDir, TAVROD_TEMPLATE_TARGETS_DIR, target)
    const files = {}
    for (const filename of tavrodTemplateTargetFilenames(target)) {
      write(join(targetDir, filename), targetContents(target, filename))
      files[filename] = sha256(join(targetDir, filename))
    }
    manifestTargets[target] = { files }
  }
  write(
    join(templateDir, TAVROD_TEMPLATE_MANIFEST_FILENAME),
    JSON.stringify({ schemaVersion: 3, commonSha256, targets: manifestTargets })
  )
}

function writePrebuildSlots(root, targets) {
  const prebuildsDir = join(root, 'out', 'tavrod-prebuilds')
  const slots = {}
  for (const target of targets) {
    const files = {}
    for (const relative of ['bin/tavro-rust', 'provider-exec/tavro-provider-exec']) {
      const path = join(prebuildsDir, target, ...relative.split('/'))
      write(path, `prebuild:${target}:${relative}`)
      files[relative] = sha256(path)
    }
    slots[target] = {
      platform: target.split('-')[0],
      arch: target.split('-')[1],
      libc: target.endsWith('-glibc') ? 'glibc' : 'none',
      napi: 8,
      files
    }
  }
  write(
    join(prebuildsDir, 'manifest.json'),
    JSON.stringify({
      schemaVersion: 2,
      module: 'node-pty',
      version: '1.1.0',
      napi: 8,
      nodeHeaders: '24.22.3',
      slots
    })
  )
}

describe('local tavrod target selection', () => {
  it('defaults to Linux glibc remote targets plus the host target', () => {
    expect(parseLocalTavrodTargets({}, { platform: 'darwin', arch: 'arm64' })).toEqual([
      'linux-x64-glibc',
      'linux-arm64-glibc',
      'darwin-arm64'
    ])
    expect(
      parseLocalTavrodTargets(
        { [TAVROD_LOCAL_TARGETS_ENV]: 'linux-arm64-glibc, linux-arm64-glibc' },
        { platform: 'darwin', arch: 'arm64' }
      )
    ).toEqual(['linux-arm64-glibc'])
    expect(() =>
      parseLocalTavrodTargets(
        { [TAVROD_LOCAL_TARGETS_ENV]: 'windows-unknown' },
        { platform: 'darwin', arch: 'arm64' }
      )
    ).toThrow(/unknown target/)
  })
})

describe('local tavrod template provisioning', () => {
  it('copies a qualified template source and verifies a local target subset', () => {
    const root = temporaryRoot()
    const source = join(root, 'downloaded-template')
    writeFullTemplate(source)
    const templateDir = prepareLocalTavrodTemplate({
      root,
      env: {
        [TAVROD_TEMPLATE_SOURCE_ENV]: source,
        [TAVROD_LOCAL_TARGETS_ENV]: SUBSET.join(',')
      },
      log: () => {},
      artifactRepos: []
    })
    expect(templateDir).toBe(join(root, 'out', 'tavrod-template'))
    expect(readFileSync(join(templateDir, TAVROD_TEMPLATE_MANIFEST_FILENAME), 'utf8')).toEqual(
      readFileSync(join(source, TAVROD_TEMPLATE_MANIFEST_FILENAME), 'utf8')
    )
    const sidecar = JSON.parse(
      readFileSync(join(root, 'out', TAVROD_TEMPLATE_LOCAL_TARGETS_FILENAME), 'utf8')
    )
    expect(sidecar.targets).toEqual([...TAVROD_TEMPLATE_TARGETS].sort())
  })

  it('rejects a source template that omits a required local target', () => {
    const root = temporaryRoot()
    const source = join(root, 'downloaded-template')
    writeFullTemplate(source, ['linux-x64-glibc'])
    expect(() =>
      prepareLocalTavrodTemplate({
        root,
        env: {
          [TAVROD_TEMPLATE_SOURCE_ENV]: source,
          [TAVROD_LOCAL_TARGETS_ENV]: SUBSET.join(',')
        },
        log: () => {},
        artifactRepos: []
      })
    ).toThrow(/missing required target\(s\): darwin-arm64/)
  })

  it('builds the selected local subset when prebuild slots are present', () => {
    const root = temporaryRoot()
    write(join(root, 'out', 'mobile-web', 'manifest.json'), '{}')
    writePrebuildSlots(root, SUBSET)
    const invocations = []
    const templateDir = prepareLocalTavrodTemplate({
      root,
      env: { [TAVROD_LOCAL_TARGETS_ENV]: SUBSET.join(',') },
      log: () => {},
      artifactRepos: [],
      platform: 'darwin',
      arch: 'arm64',
      run: (program, args) => {
        invocations.push([program, args])
        if (args.includes('--targets')) {
          writeFullTemplate(join(root, 'out', 'tavrod-template'), SUBSET)
          return ''
        }
        throw new Error(`unexpected process: ${program} ${args.join(' ')}`)
      }
    })
    expect(templateDir).toBe(join(root, 'out', 'tavrod-template'))
    expect(invocations).toHaveLength(1)
    expect(invocations[0][1]).toEqual([
      join(root, 'config/scripts/tavrod-distribution/template/build-tavrod-template.mjs'),
      '--targets',
      SUBSET.join(',')
    ])
  })

  it('builds a missing host prebuild slot before assembling the local template', () => {
    const root = temporaryRoot()
    write(join(root, 'out', 'mobile-web', 'manifest.json'), '{}')
    const calls = []
    prepareLocalTavrodTemplate({
      root,
      env: { [TAVROD_LOCAL_TARGETS_ENV]: 'darwin-arm64' },
      log: () => {},
      artifactRepos: [],
      platform: 'darwin',
      arch: 'arm64',
      run: (program, args) => {
        calls.push([program, args.join(' ')])
        if (args.includes('--slot=darwin-arm64')) {
          writePrebuildSlots(root, ['darwin-arm64'])
          return ''
        }
        if (args.includes('--targets')) {
          writeFullTemplate(join(root, 'out', 'tavrod-template'), ['darwin-arm64'])
          return ''
        }
        throw new Error(`unexpected ${program} ${args.join(' ')}`)
      }
    })
    expect(calls[0][1]).toContain('build-tavrod-prebuilds.mjs --slot=darwin-arm64')
    expect(calls[1][1]).toContain('build-tavrod-template.mjs --targets darwin-arm64')
  })

  it('builds a missing Linux glibc slot in the pinned manylinux container', () => {
    const root = temporaryRoot()
    write(join(root, 'out', 'mobile-web', 'manifest.json'), '{}')
    const calls = []
    prepareLocalTavrodTemplate({
      root,
      env: { [TAVROD_LOCAL_TARGETS_ENV]: 'linux-x64-glibc' },
      log: () => {},
      artifactRepos: [],
      platform: 'darwin',
      arch: 'arm64',
      run: (program, args) => {
        const joined = args.join(' ')
        calls.push([program, joined])
        if (joined.includes('pinned-node-downloads.mjs')) {
          write(
            join(root, 'out', 'node-runtime-cache', 'node-v24.22.3-linux-x64', 'bin', 'node'),
            'node'
          )
          return ''
        }
        if (program === 'docker') {
          expect(joined).toContain('--platform linux/amd64')
          expect(joined).toContain('manylinux_2_28_x86_64')
          expect(joined).toContain('build-tavrod-prebuilds.mjs --slot=linux-x64-glibc')
          writePrebuildSlots(root, ['linux-x64-glibc'])
          return ''
        }
        if (args.includes('--targets')) {
          writeFullTemplate(join(root, 'out', 'tavrod-template'), ['linux-x64-glibc'])
          return ''
        }
        throw new Error(`unexpected ${program} ${joined}`)
      }
    })
    expect(calls.map(([, joined]) => joined).join('\n')).toMatch(
      /pinned-node-downloads\.mjs linux-x64-glibc[\s\S]*run --rm --platform linux\/amd64[\s\S]*manylinux_2_28_x86_64[\s\S]*build-tavrod-template\.mjs --targets linux-x64-glibc/
    )
  })

  it('fetches the latest matching gh artifact, caches it, and skips artifacts missing local targets', () => {
    const root = temporaryRoot()
    const artifactList = {
      artifacts: [
        {
          id: 42,
          name: 'tavrod-template',
          expired: false,
          created_at: '2026-12-16T00:00:00Z',
          workflow_run: { id: 99 }
        },
        {
          id: 41,
          name: 'tavrod-template',
          expired: false,
          created_at: '2026-12-15T00:00:00Z',
          workflow_run: { id: 98 }
        }
      ]
    }
    let downloads = 0
    let allowDownload = true
    const run = (program, args) => {
      if (program === 'gh' && args[0] === 'api') {
        return JSON.stringify(artifactList)
      }
      if (program === 'gh' && args[0] === 'run' && args[1] === 'download') {
        if (!allowDownload) {
          throw new Error('download should have been served from cache')
        }
        downloads += 1
        const dir = args[args.indexOf('--dir') + 1]
        // Newest artifact lacks darwin-arm64; the older one is complete for the requested subset.
        writeFullTemplate(dir, downloads === 1 ? ['linux-x64-glibc'] : SUBSET)
        return ''
      }
      throw new Error(`unexpected process: ${program} ${args.join(' ')}`)
    }
    const env = {
      [TAVROD_LOCAL_TARGETS_ENV]: SUBSET.join(',')
    }
    const templateDir = prepareLocalTavrodTemplate({
      root,
      env,
      log: () => {},
      artifactRepos: ['example/repo'],
      run
    })
    expect(templateDir).toBe(join(root, 'out', 'tavrod-template'))
    expect(downloads).toBe(2)
    expect(
      readFileSync(
        join(
          root,
          'out',
          '.tavrod-template-cache',
          'example--repo-41',
          'tavrod-template',
          TAVROD_TEMPLATE_MANIFEST_FILENAME
        ),
        'utf8'
      )
    ).toContain('darwin-arm64')

    rmSync(join(root, 'out', 'tavrod-template'), { recursive: true, force: true })
    allowDownload = false
    const cachedDir = prepareLocalTavrodTemplate({
      root,
      env,
      log: () => {},
      artifactRepos: ['example/repo'],
      run
    })
    expect(cachedDir).toBe(join(root, 'out', 'tavrod-template'))
    expect(downloads).toBe(2)
  })

  it('refuses to package when no artifact exists and a target cannot be built locally', () => {
    const root = temporaryRoot()
    write(join(root, 'out', 'mobile-web', 'manifest.json'), '{}')
    write(
      join(root, 'out', 'tavrod-prebuilds', 'manifest.json'),
      JSON.stringify({
        schemaVersion: 2,
        module: 'node-pty',
        version: '1.1.0',
        napi: 8,
        nodeHeaders: '24.22.3',
        slots: {}
      })
    )
    expect(() =>
      prepareLocalTavrodTemplate({
        root,
        env: { [TAVROD_LOCAL_TARGETS_ENV]: 'win32-x64' },
        log: () => {},
        artifactRepos: [],
        platform: 'darwin',
        arch: 'arm64',
        run: () => {
          throw new Error('must not spawn')
        }
      })
    ).toThrow(/Local prebuild for win32-x64 is unavailable/)
  })

  it('rejects an incomplete existing template instead of shipping SSH Linux hosts an unusable bundle', () => {
    const root = temporaryRoot()
    writeFullTemplate(join(root, 'out', 'tavrod-template'), ['linux-x64-glibc'])
    expect(() =>
      prepareLocalTavrodTemplate({
        root,
        env: { [TAVROD_LOCAL_TARGETS_ENV]: SUBSET.join(',') },
        log: () => {},
        artifactRepos: []
      })
    ).toThrow(/missing required target\(s\): darwin-arm64/)
  })
})

describe('packaged builder tavrod template guard', () => {
  it('requires a complete verified template when TAVRO_REQUIRE_TAVROD_TEMPLATE=1', () => {
    const root = temporaryRoot()
    const required = { TAVRO_REQUIRE_TAVROD_TEMPLATE: '1' }
    expect(() => assertTavrodTemplateBuilt(root, required)).toThrow(/is missing/)

    writeFullTemplate(join(root, 'out', 'tavrod-template'))
    expect(() => assertTavrodTemplateBuilt(root, required)).not.toThrow()

    write(join(root, 'out', 'tavrod-template', 'tavrod.js'), 'tampered')
    expect(() => assertTavrodTemplateBuilt(root, required)).toThrow(/checksum mismatch/)
  })

  it('accepts a verified local target subset only outside release channels', () => {
    const root = temporaryRoot()
    writeFullTemplate(join(root, 'out', 'tavrod-template'), SUBSET)
    const localEnv = {
      TAVRO_REQUIRE_TAVROD_TEMPLATE: '1',
      TAVRO_TAVROD_TEMPLATE_VERIFY_TARGETS: SUBSET.join(',')
    }
    expect(() => assertTavrodTemplateBuilt(root, localEnv)).not.toThrow()
    expect(() =>
      assertTavrodTemplateBuilt(root, {
        TAVRO_REQUIRE_TAVROD_TEMPLATE: '1',
        TAVRO_MAC_RELEASE: '1'
      })
    ).toThrow(/target manifest inventory mismatch/)
  })

  it('rejects empty or symlinked template manifest files', () => {
    const root = temporaryRoot()
    writeFullTemplate(join(root, 'out', 'tavrod-template'))
    const manifestPath = join(root, 'out', 'tavrod-template', TAVROD_TEMPLATE_MANIFEST_FILENAME)
    const backup = join(root, 'manifest-backup.json')
    renameSync(manifestPath, backup)
    symlinkSync(backup, manifestPath)
    expect(() => assertTavrodTemplateBuilt(root, { TAVRO_REQUIRE_TAVROD_TEMPLATE: '1' })).toThrow(
      /not a regular file/
    )
    rmSync(manifestPath)
    write(manifestPath, '')
    expect(() => assertTavrodTemplateBuilt(root, { TAVRO_REQUIRE_TAVROD_TEMPLATE: '1' })).toThrow(
      /is empty/
    )
  })
})
