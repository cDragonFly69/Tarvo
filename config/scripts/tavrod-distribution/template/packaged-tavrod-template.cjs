// Desktop deployment template ships JS/addons for every target, with no Node runtime (D2); SSH/managed deployments materialize its slots.
// Reseal SignPath-modified binaries: node config/scripts/packaged-tavrod-template.cjs --reseal-signed <appDir> <signedListFile>.
const { createHash } = require('node:crypto')
const {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  writeFileSync
} = require('node:fs')
const { join, relative, resolve, sep } = require('node:path')
const {
  TAVROD_TEMPLATE_MANIFEST_FILENAME,
  TAVROD_TEMPLATE_TARGETS_DIR
} = require('../../../../src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts')
const {
  verifyPackagedTavrodTemplate,
  verifyTavrodTemplateTargets
} = require('./verify-packaged-tavrod-template.cjs')
const {
  compactPackagedTavrodRipgrep,
  resealSignedPackagedRipgrep
} = require('./compact-packaged-tavrod-ripgrep.cjs')
const {
  referencePackagedTavrodBrowser,
  resealSignedPackagedBrowser
} = require('./packaged-tavrod-browser.cjs')

const TAVROD_TEMPLATE_RESOURCE_DIR = 'tavrod-template'
const tavrodTemplateExtraResource = {
  from: 'out/tavrod-template',
  to: TAVROD_TEMPLATE_RESOURCE_DIR
}
// Why a second entry: electron-builder's copy filter always drops a source's root node_modules.
const tavrodTemplateNodeModulesExtraResource = {
  from: `${tavrodTemplateExtraResource.from}/node_modules`,
  to: `${TAVROD_TEMPLATE_RESOURCE_DIR}/node_modules`
}
// Exclude whole tree from automatic codesign (ELF/PE); afterPack signs darwin files and reseals their hashes before app signing.
const tavrodTemplateMacSignIgnore = ['/tavrod-template/']

// Mach-O thin (both byte orders, 32/64-bit) and fat headers.
const MACH_O_MAGICS = new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'])

/** Local packaging scripts and release packaging set it; only explicit legacy/test jobs may opt out. */
function isTavrodTemplateRequired(env = process.env) {
  return env.TAVRO_REQUIRE_TAVROD_TEMPLATE === '1'
}

function isReleaseChannelEnv(env) {
  return ['TAVRO_MAC_RELEASE', 'TAVRO_MAC_HOURLY', 'TAVRO_MAC_DAILY', 'TAVRO_MAC_ADHOC'].some(
    (name) => env[name] === '1'
  )
}

function packagedTemplateVerifyTargets(env = process.env) {
  if (isReleaseChannelEnv(env)) {
    return null
  }
  const configured = env.TAVRO_TAVROD_TEMPLATE_VERIFY_TARGETS?.trim()
  if (!configured) {
    return null
  }
  const targets = configured
    .split(',')
    .map((target) => target.trim())
    .filter(Boolean)
  return targets.length > 0 ? targets : null
}

function verifyPackagedTavrodTemplateForEnv(resourcesDir, env = process.env) {
  const targets = packagedTemplateVerifyTargets(env)
  if (targets) {
    verifyTavrodTemplateTargets(resourcesDir, targets)
    return
  }
  verifyPackagedTavrodTemplate(resourcesDir)
}

function localTemplateVerifyTargets(outDir, env) {
  if (isReleaseChannelEnv(env)) {
    return null
  }
  const configured = env.TAVRO_TAVROD_TEMPLATE_VERIFY_TARGETS?.trim()
  if (configured) {
    return configured
      .split(',')
      .map((target) => target.trim())
      .filter(Boolean)
  }
  const sidecar = join(outDir, '.tavrod-template-targets.json')
  try {
    const parsed = JSON.parse(readFileSync(sidecar, 'utf8'))
    return Array.isArray(parsed.targets) && parsed.targets.length > 0 ? parsed.targets : null
  } catch {
    return null
  }
}

// Why: electron-builder only warns on a missing extraResources source.
function assertTavrodTemplateBuilt(
  projectDir = join(__dirname, '../../..', '..'),
  env = process.env
) {
  const outDir = join(projectDir, 'out')
  const manifest = join(
    projectDir,
    tavrodTemplateExtraResource.from,
    TAVROD_TEMPLATE_MANIFEST_FILENAME
  )
  if (!isTavrodTemplateRequired(env)) {
    return
  }
  if (!existsSync(manifest)) {
    throw new Error(
      `TAVRO_REQUIRE_TAVROD_TEMPLATE=1 but ${manifest} is missing; download the merged template ` +
        'from the release template job, or build it with `pnpm build:tavrod-template`.'
    )
  }
  // Release/CI verifies every target; local builds verify their explicit subset with hashes and inventory.
  const verifyTargets = localTemplateVerifyTargets(outDir, env)
  if (verifyTargets) {
    verifyTavrodTemplateTargets(outDir, verifyTargets)
    return
  }
  verifyPackagedTavrodTemplate(outDir)
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function isMachO(path) {
  const fd = openSync(path, 'r')
  try {
    const header = Buffer.alloc(4)
    return readSync(fd, header, 0, 4, 0) === 4 && MACH_O_MAGICS.has(header.toString('hex'))
  } finally {
    closeSync(fd)
  }
}

/** Template-relative paths of the darwin targets' Mach-O files, which macOS signing rewrites. */
function findTavrodTemplateMachOFiles(templateDir) {
  const targetsDir = join(templateDir, TAVROD_TEMPLATE_TARGETS_DIR)
  return readdirSync(targetsDir)
    .filter((target) => target.startsWith('darwin-'))
    .flatMap((target) =>
      readdirSync(join(targetsDir, target), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && isMachO(join(entry.parentPath, entry.name)))
        .map((entry) =>
          relative(templateDir, join(entry.parentPath, entry.name)).split(sep).join('/')
        )
    )
    .sort()
}

// Reseal only signer-named files; verify all others against build hashes so resealing cannot launder unrelated changes.
function resealTavrodTemplateManifest(templateDir, signedPaths) {
  const manifestPath = join(templateDir, TAVROD_TEMPLATE_MANIFEST_FILENAME)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  for (const path of signedPaths) {
    const segments = path.split('/')
    const target =
      segments[0] === TAVROD_TEMPLATE_TARGETS_DIR ? manifest.targets?.[segments[1]] : undefined
    const filename = segments.slice(2).join('/')
    const digest = () => sha256(join(templateDir, ...segments))
    if (target?.files && Object.hasOwn(target.files, filename)) {
      target.files[filename] = digest()
    } else if (target && target.browserName === filename) {
      target.browserSha256 = digest()
    } else if (!target && Object.hasOwn(manifest.commonSha256 ?? {}, path)) {
      manifest.commonSha256[path] = digest()
    } else {
      throw new Error(`[packaged-tavrod-template] ${path} is not a template manifest entry`)
    }
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
}

// Notarization requires Developer ID on nested Mach-O: afterPack signs, reseals and verifies exact shipped bytes.
async function finalizePackagedTavrodTemplate(resourcesDir, options) {
  const { platform, env = process.env, signMacBinary } = options
  const templateDir = join(resourcesDir, TAVROD_TEMPLATE_RESOURCE_DIR)
  if (!existsSync(templateDir)) {
    if (isTavrodTemplateRequired(env)) {
      throw new Error(`Packaged app is missing the tavrod deployment template: ${templateDir}`)
    }
    console.log('[packaged-tavrod-template] skipped: this build ships no tavrod template')
    return
  }
  if (platform === 'darwin') {
    const machO = findTavrodTemplateMachOFiles(templateDir)
    for (const path of machO) {
      await signMacBinary(join(templateDir, ...path.split('/')))
    }
    resealTavrodTemplateManifest(templateDir, machO)
  }
  const verify = (dir) => verifyPackagedTavrodTemplateForEnv(dir, env)
  compactPackagedTavrodRipgrep(resourcesDir, verify)
  referencePackagedTavrodBrowser(resourcesDir, verify)
}

/** `inner-signing-list.txt` lines are app-relative Windows paths; keep the template's. */
function resealSignedWindowsApp(appDir, signedListFile) {
  const prefix = `resources/${TAVROD_TEMPLATE_RESOURCE_DIR}/`
  const signedAppPaths = readFileSync(signedListFile, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim().replaceAll('\\', '/'))
  const signed = signedAppPaths
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length))
  const resourcesDir = join(appDir, 'resources')
  if (!existsSync(join(resourcesDir, TAVROD_TEMPLATE_RESOURCE_DIR))) {
    if (isTavrodTemplateRequired()) {
      throw new Error(`Signed app is missing the tavrod deployment template under ${resourcesDir}`)
    }
    console.log('[packaged-tavrod-template] skipped reseal: this build ships no tavrod template')
    return
  }
  resealTavrodTemplateManifest(join(resourcesDir, TAVROD_TEMPLATE_RESOURCE_DIR), signed)
  const signedResources = signedAppPaths
    .filter((path) => path.startsWith('resources/'))
    .map((path) => path.slice(10))
  resealSignedPackagedRipgrep(resourcesDir, signedResources)
  resealSignedPackagedBrowser(resourcesDir, signedResources)
  verifyPackagedTavrodTemplate(resourcesDir)
  console.log(`[packaged-tavrod-template] resealed ${signed.length} signed template file(s)`)
}

module.exports = {
  TAVROD_TEMPLATE_RESOURCE_DIR,
  assertTavrodTemplateBuilt,
  finalizePackagedTavrodTemplate,
  findTavrodTemplateMachOFiles,
  isTavrodTemplateRequired,
  tavrodTemplateExtraResource,
  tavrodTemplateNodeModulesExtraResource,
  tavrodTemplateMacSignIgnore,
  resealTavrodTemplateManifest,
  resealSignedWindowsApp
}

if (require.main === module) {
  const [flag, appDir, signedListFile] = process.argv.slice(2)
  if (flag !== '--reseal-signed' || !appDir || !signedListFile) {
    console.error('usage: packaged-tavrod-template.cjs --reseal-signed <appDir> <signedListFile>')
    process.exit(2)
  }
  resealSignedWindowsApp(resolve(appDir), resolve(signedListFile))
}
