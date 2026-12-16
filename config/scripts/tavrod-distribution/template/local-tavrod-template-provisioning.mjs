// Local desktop packages ship the same tavrod server template SSH/Linux hosts deploy; fail closed when it is absent.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  TAVROD_MOBILE_WEB_MANIFEST,
  TAVROD_TEMPLATE_MANIFEST_FILENAME
} from '../../../../src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts'
import { TAVROD_TEMPLATE_TARGETS } from '../../../../src/shared/node-runtime/node-runtime-pin.ts'
import { findSlotProblems, readManifest } from '../prebuilds/tavrod-prebuild-slot-contents.mjs'
import { verifyPackagedTavrodTemplate } from './verify-packaged-tavrod-template.cjs'

export const TAVROD_TEMPLATE_REQUIRED_ENV = 'TAVRO_REQUIRE_TAVROD_TEMPLATE'
export const TAVROD_TEMPLATE_SOURCE_ENV = 'TAVRO_TAVROD_TEMPLATE_SOURCE'

export function localTavrodTemplatePaths(root = resolve(import.meta.dirname, '../../../..')) {
  const outDir = join(root, 'out')
  return {
    outDir,
    templateDir: join(outDir, 'tavrod-template'),
    manifestPath: join(outDir, 'tavrod-template', TAVROD_TEMPLATE_MANIFEST_FILENAME),
    mobileWebManifest: join(root, TAVROD_MOBILE_WEB_MANIFEST),
    prebuildsDir: join(outDir, 'tavrod-prebuilds'),
    buildScript: join(root, 'config/scripts/tavrod-distribution/template/build-tavrod-template.mjs')
  }
}

function missingPrebuildSlots(prebuildsDir) {
  return findSlotProblems(readManifest(prebuildsDir), prebuildsDir, TAVROD_TEMPLATE_TARGETS)
}

function copyTemplateSource(source, templateDir) {
  const sourceDir = resolve(source)
  if (!existsSync(join(sourceDir, TAVROD_TEMPLATE_MANIFEST_FILENAME))) {
    throw new Error(
      `${TAVROD_TEMPLATE_SOURCE_ENV} does not point at a tavrod template directory (missing ` +
        `${TAVROD_TEMPLATE_MANIFEST_FILENAME}): ${sourceDir}`
    )
  }
  if (sourceDir === resolve(templateDir)) {
    return
  }
  rmSync(templateDir, { recursive: true, force: true })
  mkdirSync(dirname(templateDir), { recursive: true })
  cpSync(sourceDir, templateDir, { recursive: true })
}

/**
 * Makes `out/tavrod-template` a complete verified template before electron-builder runs.
 * Accepted inputs, in order: an explicit template source directory, an existing valid build, or
 * a local build when every node-pty prebuild slot is present. Anything else throws.
 */
export function prepareLocalTavrodTemplate({
  root = resolve(import.meta.dirname, '../../../..'),
  env = process.env,
  run = execFileSync,
  log = console.log
} = {}) {
  const paths = localTavrodTemplatePaths(root)
  const source = env[TAVROD_TEMPLATE_SOURCE_ENV]?.trim()
  if (source) {
    copyTemplateSource(resolve(root, source), paths.templateDir)
    verifyPackagedTavrodTemplate(paths.outDir)
    log(`[tavrod-template] using ${resolve(root, source)}`)
    return paths.templateDir
  }
  if (existsSync(paths.manifestPath)) {
    verifyPackagedTavrodTemplate(paths.outDir)
    log(`[tavrod-template] using existing ${paths.templateDir}`)
    return paths.templateDir
  }
  if (!existsSync(paths.mobileWebManifest)) {
    throw new Error(
      `Refusing to package without a tavrod server template: ${paths.templateDir} is missing and ` +
        `${TAVROD_MOBILE_WEB_MANIFEST} has not been built. Run the desktop asset build first ` +
        `(pnpm build:desktop:assets), or supply a qualified template with ${TAVROD_TEMPLATE_SOURCE_ENV}.`
    )
  }
  const slotProblems = missingPrebuildSlots(paths.prebuildsDir)
  if (slotProblems.length > 0) {
    throw new Error(
      [
        `Refusing to package without the tavrod server template every SSH host needs: ${paths.templateDir} is missing.`,
        `Building it locally needs node-pty prebuild slots for every target; missing: ${slotProblems.join('; ')}.`,
        `Use the qualified CI "tavrod-template" artifact: extract it to out/tavrod-template, or set ` +
          `${TAVROD_TEMPLATE_SOURCE_ENV}=<extracted directory>. Packaging will not silently ship an app ` +
          'that reports "this Tavro build doesn’t include the server" on SSH hosts.'
      ].join('\n')
    )
  }
  log('[tavrod-template] building out/tavrod-template from local prebuild slots')
  run(process.execPath, [paths.buildScript], { cwd: root, env, stdio: 'inherit' })
  verifyPackagedTavrodTemplate(paths.outDir)
  return paths.templateDir
}

export function requireTavrodTemplateEnv(env = process.env) {
  return { ...env, [TAVROD_TEMPLATE_REQUIRED_ENV]: '1' }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  prepareLocalTavrodTemplate()
}
