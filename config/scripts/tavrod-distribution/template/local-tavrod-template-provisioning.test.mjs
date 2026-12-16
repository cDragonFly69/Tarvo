import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  prepareLocalTavrodTemplate,
  TAVROD_TEMPLATE_SOURCE_ENV
} from './local-tavrod-template-provisioning.mjs'

const require = createRequire(import.meta.url)
const { assertTavrodTemplateBuilt } = require('./packaged-tavrod-template.cjs')

const PAGE_ASSETS = ['out/mobile-web/index.html']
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

describe('local tavrod template provisioning', () => {
  it('copies a qualified template source into out/tavrod-template and verifies every target', () => {
    const root = temporaryRoot()
    const source = join(root, 'downloaded-template')
    writeFullTemplate(source)
    const templateDir = prepareLocalTavrodTemplate({
      root,
      env: { [TAVROD_TEMPLATE_SOURCE_ENV]: source },
      log: () => {}
    })
    expect(templateDir).toBe(join(root, 'out', 'tavrod-template'))
    expect(readFileSync(join(templateDir, TAVROD_TEMPLATE_MANIFEST_FILENAME), 'utf8')).toEqual(
      readFileSync(join(source, TAVROD_TEMPLATE_MANIFEST_FILENAME), 'utf8')
    )
  })

  it('refuses to package when the template is missing and local prebuild slots are incomplete', () => {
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
    expect(() => prepareLocalTavrodTemplate({ root, env: {}, log: () => {} })).toThrow(
      /Refusing to package without the tavrod server template[\s\S]*linux-x64-glibc: not built/
    )
  })

  it('rejects an incomplete template instead of shipping SSH Linux hosts an unusable bundle', () => {
    const root = temporaryRoot()
    writeFullTemplate(join(root, 'out', 'tavrod-template'), ['linux-x64-glibc'])
    expect(() => prepareLocalTavrodTemplate({ root, env: {}, log: () => {} })).toThrow(
      /target manifest inventory mismatch/
    )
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
})
