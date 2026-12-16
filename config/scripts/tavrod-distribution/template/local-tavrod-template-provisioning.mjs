// Local desktop packages ship the same tavrod server template SSH/Linux hosts deploy.
// Release/CI stays strict on every target; local builds may assemble or fetch a verified target subset.
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import {
  TAVROD_MOBILE_WEB_MANIFEST,
  TAVROD_TEMPLATE_MANIFEST_FILENAME
} from '../../../../src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts'
import {
  TAVROD_TEMPLATE_TARGETS,
  nodeRuntimeAsset,
  nodeRuntimeExecutablePath
} from '../../../../src/shared/node-runtime/node-runtime-pin.ts'
import { findSlotProblems, readManifest } from '../prebuilds/tavrod-prebuild-slot-contents.mjs'
import {
  verifyPackagedTavrodTemplate,
  verifyTavrodTemplateTargets
} from './verify-packaged-tavrod-template.cjs'

export const TAVROD_TEMPLATE_REQUIRED_ENV = 'TAVRO_REQUIRE_TAVROD_TEMPLATE'
export const TAVROD_TEMPLATE_SOURCE_ENV = 'TAVRO_TAVROD_TEMPLATE_SOURCE'
export const TAVROD_LOCAL_TARGETS_ENV = 'TAVRO_LOCAL_TAVROD_TARGETS'
export const TAVROD_TEMPLATE_VERIFY_TARGETS_ENV = 'TAVRO_TAVROD_TEMPLATE_VERIFY_TARGETS'
export const TAVROD_TEMPLATE_ARTIFACT_REPOS_ENV = 'TAVRO_TAVROD_TEMPLATE_ARTIFACT_REPOS'
export const TAVROD_TEMPLATE_CACHE_ENV = 'TAVRO_TAVROD_TEMPLATE_CACHE_DIR'
export const TAVROD_TEMPLATE_LOCAL_TARGETS_FILENAME = '.tavrod-template-targets.json'
export const DEFAULT_LOCAL_REMOTE_TARGETS = ['linux-x64-glibc', 'linux-arm64-glibc']

const PREBUILD_SCRIPT = 'config/scripts/tavrod-distribution/prebuilds/build-tavrod-prebuilds.mjs'
const PINNED_NODE_SCRIPT = 'config/scripts/tavrod-distribution/prebuilds/pinned-node-downloads.mjs'

// CI-qualified glibc 2.28 images: local Linux slots compile with the same libc floor as release runners.
const DOCKER_GLIBC_PREBUILD_IMAGES = {
  'linux-x64-glibc': {
    platform: 'linux/amd64',
    image:
      'quay.io/pypa/manylinux_2_28_x86_64@sha256:407f771c51a2c3e83ebe5a7970b4289ead3a6db21d9b9c089168775cad11d328'
  },
  'linux-arm64-glibc': {
    platform: 'linux/arm64',
    image:
      'quay.io/pypa/manylinux_2_28_aarch64@sha256:c22ffd129ac99a8a42d1f2c2f4e88a9089288dd9ee987a7092da1c7dc48f27a9'
  }
}

export function localTavrodTemplatePaths(root = resolve(import.meta.dirname, '../../../..')) {
  const outDir = join(root, 'out')
  return {
    root,
    outDir,
    templateDir: join(outDir, 'tavrod-template'),
    manifestPath: join(outDir, 'tavrod-template', TAVROD_TEMPLATE_MANIFEST_FILENAME),
    mobileWebManifest: join(root, TAVROD_MOBILE_WEB_MANIFEST),
    prebuildsDir: join(outDir, 'tavrod-prebuilds'),
    cacheDir: join(outDir, '.tavrod-template-cache'),
    buildScript: join(
      root,
      'config/scripts/tavrod-distribution/template/build-tavrod-template.mjs'
    ),
    prebuildScript: join(root, PREBUILD_SCRIPT),
    pinnedNodeScript: join(root, PINNED_NODE_SCRIPT)
  }
}

function hostTemplateTarget(platform, arch) {
  if (platform === 'darwin') {
    return `darwin-${arch}`
  }
  if (platform === 'win32') {
    return `win32-${arch}`
  }
  return `linux-${arch}-glibc`
}

/** Local builds default to the Linux SSH targets plus this host; release builds stay all-target strict. */
export function parseLocalTavrodTargets(
  env = process.env,
  { platform = process.platform, arch = process.arch } = {}
) {
  const configured = env[TAVROD_LOCAL_TARGETS_ENV]?.trim()
  const targets = configured
    ? configured
        .split(',')
        .map((target) => target.trim())
        .filter(Boolean)
    : [...DEFAULT_LOCAL_REMOTE_TARGETS, hostTemplateTarget(platform, arch)]
  if (targets.length === 0) {
    throw new Error(`${TAVROD_LOCAL_TARGETS_ENV} must list at least one server target`)
  }
  const unique = [...new Set(targets)]
  const unknown = unique.filter((target) => !TAVROD_TEMPLATE_TARGETS.includes(target))
  if (unknown.length > 0) {
    throw new Error(
      `${TAVROD_LOCAL_TARGETS_ENV} has unknown target(s): ${unknown.join(', ')}; ` +
        `expected a comma-separated subset of ${TAVROD_TEMPLATE_TARGETS.join(', ')}`
    )
  }
  return unique
}

function writeLocalTargetsSidecar(outDir) {
  const manifest = JSON.parse(
    readFileSync(join(outDir, 'tavrod-template', TAVROD_TEMPLATE_MANIFEST_FILENAME), 'utf8')
  )
  writeFileSync(
    join(outDir, TAVROD_TEMPLATE_LOCAL_TARGETS_FILENAME),
    `${JSON.stringify({ schemaVersion: 1, targets: Object.keys(manifest.targets ?? {}).sort() })}\n`
  )
}

function verifyTemplate(outDir, requiredTargets, strict = false) {
  if (strict) {
    verifyPackagedTavrodTemplate(outDir)
    return
  }
  verifyTavrodTemplateTargets(outDir, requiredTargets)
  writeLocalTargetsSidecar(outDir)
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

function normalizeGitHubRepo(url) {
  const match = /^(?:https?:\/\/github\.com\/|git@github\.com:)([^/]+\/[^/]+?)(?:\.git)?$/.exec(
    url.trim()
  )
  return match?.[1] ?? null
}

/** GitHub repos to query for the qualified template artifact: explicit env, then git remotes. */
export function tavrodArtifactRepos(root, env = process.env, run = execFileSync) {
  const configured = env[TAVROD_TEMPLATE_ARTIFACT_REPOS_ENV]?.trim()
  if (configured) {
    return configured
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
  }
  try {
    const output = String(
      run('git', ['config', '--get-regexp', '^remote\\..*\\.url$'], {
        cwd: root,
        encoding: 'utf8'
      })
    )
    const repos = output
      .split('\n')
      .map((line) => normalizeGitHubRepo(line.trim().split(/\s+/).slice(1).join(' ')))
      .filter(Boolean)
    return [...new Set(repos)]
  } catch {
    return []
  }
}

export function listTavrodTemplateArtifacts({ repos, root, run }) {
  const candidates = []
  for (const repo of repos) {
    try {
      const output = String(
        run('gh', ['api', `repos/${repo}/actions/artifacts?per_page=100`], {
          cwd: root,
          encoding: 'utf8'
        })
      )
      const payload = JSON.parse(output)
      for (const artifact of payload.artifacts ?? []) {
        if (artifact.name !== 'tavrod-template' || artifact.expired) {
          continue
        }
        candidates.push({
          repo,
          id: artifact.id,
          name: artifact.name,
          runId: artifact.workflow_run?.id ?? artifact.workflow_run,
          createdAt: artifact.created_at ?? ''
        })
      }
    } catch {
      // No GitHub auth/network or repo visibility: fall through to local prebuilds.
    }
  }
  return candidates
    .filter((artifact) => artifact.runId !== undefined && artifact.runId !== null)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
}

function cacheEntryPath(cacheDir, artifact) {
  const key = `${artifact.repo.replace(/[^A-Za-z0-9._-]+/g, '--')}-${artifact.id}`
  return join(cacheDir, key)
}

function fetchTavrodTemplateArtifact({ root, paths, targets, env, run, log, artifactRepos }) {
  const repos = artifactRepos ?? tavrodArtifactRepos(root, env, run)
  if (repos.length === 0) {
    return null
  }
  const cacheDir = env[TAVROD_TEMPLATE_CACHE_ENV]?.trim()
    ? resolve(root, env[TAVROD_TEMPLATE_CACHE_ENV].trim())
    : paths.cacheDir
  mkdirSync(cacheDir, { recursive: true })
  const artifacts = listTavrodTemplateArtifacts({ repos, root, run })
  for (const artifact of artifacts.slice(0, 3)) {
    const cacheParent = cacheEntryPath(cacheDir, artifact)
    const stagingParent = join(cacheDir, `.staging-${process.pid}-${artifact.id}`)
    try {
      if (existsSync(join(cacheParent, 'tavrod-template', TAVROD_TEMPLATE_MANIFEST_FILENAME))) {
        verifyTemplate(cacheParent, targets)
        log(`[tavrod-template] reusing cached ${artifact.repo} artifact ${artifact.id}`)
        copyTemplateSource(join(cacheParent, 'tavrod-template'), paths.templateDir)
        verifyTemplate(paths.outDir, targets)
        return paths.templateDir
      }
      rmSync(stagingParent, { recursive: true, force: true })
      const stagingTemplateDir = join(stagingParent, 'tavrod-template')
      mkdirSync(stagingTemplateDir, { recursive: true })
      log(
        `[tavrod-template] downloading gh artifact ${artifact.repo}#${artifact.id} for ${targets.join(', ')}`
      )
      run(
        'gh',
        [
          'run',
          'download',
          String(artifact.runId),
          '--repo',
          artifact.repo,
          '--name',
          artifact.name,
          '--dir',
          stagingTemplateDir
        ],
        { cwd: root, env, stdio: 'inherit' }
      )
      verifyTemplate(stagingParent, targets)
      rmSync(cacheParent, { recursive: true, force: true })
      mkdirSync(dirname(cacheParent), { recursive: true })
      renameSync(stagingParent, cacheParent)
      copyTemplateSource(join(cacheParent, 'tavrod-template'), paths.templateDir)
      verifyTemplate(paths.outDir, targets)
      return paths.templateDir
    } catch (error) {
      rmSync(stagingParent, { recursive: true, force: true })
      log(
        `[tavrod-template] artifact ${artifact.repo}#${artifact.id} unusable: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  return null
}

function missingPrebuildTargets(prebuildsDir, targets) {
  const manifest = readManifest(prebuildsDir)
  return targets.filter((target) => findSlotProblems(manifest, prebuildsDir, [target]).length > 0)
}

function pnpmStoreDir(root) {
  for (const moduleName of ['typescript', 'vitest', 'esbuild']) {
    try {
      const real = realpathSync(join(root, 'node_modules', moduleName))
      const marker = '/pnpm/store'
      const index = real.indexOf(marker)
      if (index !== -1) {
        return real.slice(0, index + marker.length)
      }
    } catch {
      // Try the next module.
    }
  }
  return null
}

function buildHostPrebuildSlot({ root, target, env, run, log }) {
  log(`[tavrod-template] building local ${target} prebuild slot`)
  run(process.execPath, [join(root, PREBUILD_SCRIPT), `--slot=${target}`], {
    cwd: root,
    env: { ...env, NODE_USE_ENV_PROXY: env.NODE_USE_ENV_PROXY ?? '1' },
    stdio: 'inherit'
  })
}

function buildDockerLinuxPrebuildSlot({ root, target, env, run, log }) {
  const dockerImage = DOCKER_GLIBC_PREBUILD_IMAGES[target]
  if (!dockerImage) {
    throw new Error(
      `Cannot build ${target} prebuild slot automatically on ${process.platform}-${process.arch}; ` +
        `fetch a qualified tavrod-template artifact with gh or provide ${TAVROD_TEMPLATE_SOURCE_ENV}.`
    )
  }
  const pinned = nodeRuntimeAsset(target)
  if (!pinned) {
    throw new Error(`No pinned Node runtime for ${target}`)
  }
  log(`[tavrod-template] preparing pinned Node ${target} for Docker prebuild`)
  run(process.execPath, [join(root, PINNED_NODE_SCRIPT), target], {
    cwd: root,
    env: { ...env, NODE_USE_ENV_PROXY: env.NODE_USE_ENV_PROXY ?? '1' },
    stdio: 'inherit'
  })
  const cacheRoot = env.TAVRO_NODE_RUNTIME_CACHE_DIR?.trim()
    ? resolve(root, env.TAVRO_NODE_RUNTIME_CACHE_DIR.trim())
    : join(root, 'out', 'node-runtime-cache')
  const nodePath = join(cacheRoot, nodeRuntimeExecutablePath(target, pinned.archive))
  if (!existsSync(nodePath)) {
    throw new Error(`Pinned Node for ${target} is missing after download: ${nodePath}`)
  }
  const toolHome = join(root, 'out', '.tavrod-prebuild-tools', target)
  mkdirSync(toolHome, { recursive: true })
  const store = pnpmStoreDir(root)
  const nodeDir = dirname(nodePath)
  const shell = [
    'set -euo pipefail',
    `export PATH="${nodeDir}:$PATH"`,
    'node --version',
    'sh config/scripts/tavrod-distribution/prebuilds/install-tavrod-linux-rust.sh',
    'export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"',
    `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON config/scripts/tavrod-distribution/prebuilds/build-tavrod-prebuilds.mjs --slot=${target}`
  ].join('\n')
  const volumes = ['-v', `${root}:${root}`]
  if (store) {
    volumes.push('-v', `${store}:${store}:ro`)
  }
  log(`[tavrod-template] building ${target} prebuild slot in Docker`)
  try {
    run(
      'docker',
      [
        'run',
        '--rm',
        '--platform',
        dockerImage.platform,
        '--user',
        `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
        '-e',
        `HOME=${toolHome}`,
        '-e',
        'PYTHON=/opt/python/cp312-cp312/bin/python3',
        '-e',
        'npm_config_python=/opt/python/cp312-cp312/bin/python3',
        '-e',
        'CC=gcc',
        '-e',
        'CXX=g++',
        '-e',
        'TAVRO_BACKGROUND_LAUNCH=1',
        ...volumes,
        '-w',
        root,
        dockerImage.image,
        'bash',
        '-lc',
        shell
      ],
      { cwd: root, env, stdio: 'inherit' }
    )
  } catch (error) {
    throw new Error(
      `Docker prebuild for ${target} failed. Ensure Docker can pull the pinned manylinux image, ` +
        `or supply a qualified tavrod-template artifact via gh or ${TAVROD_TEMPLATE_SOURCE_ENV}. ` +
        `Cause: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

function ensureLocalPrebuilds({ root, paths, targets, env, run, log, platform, arch }) {
  const missing = missingPrebuildTargets(paths.prebuildsDir, targets)
  const hostTarget = hostTemplateTarget(platform, arch)
  for (const target of missing) {
    if (target === hostTarget) {
      buildHostPrebuildSlot({ root, target, env, run, log })
    } else if (target.startsWith('linux-') && target.endsWith('-glibc')) {
      buildDockerLinuxPrebuildSlot({ root, target, env, run, log })
    } else {
      throw new Error(
        `Local prebuild for ${target} is unavailable on ${platform}-${arch}; ` +
          `supply a qualified tavrod-template artifact (gh) or ${TAVROD_TEMPLATE_SOURCE_ENV}.`
      )
    }
  }
  const remaining = missingPrebuildTargets(paths.prebuildsDir, targets)
  if (remaining.length > 0) {
    throw new Error(`Local prebuild slots are still incomplete: ${remaining.join(', ')}`)
  }
}

/**
 * Makes `out/tavrod-template` a verified template before electron-builder runs.
 * Priority: explicit source, existing verified template, latest matching gh artifact, local build.
 */
export function prepareLocalTavrodTemplate({
  root = resolve(import.meta.dirname, '../../../..'),
  env = process.env,
  run = execFileSync,
  log = console.log,
  platform = process.platform,
  arch = process.arch,
  artifactRepos
} = {}) {
  const paths = localTavrodTemplatePaths(root)
  const strict = env.TAVRO_MAC_RELEASE === '1'
  const targets = strict
    ? [...TAVROD_TEMPLATE_TARGETS]
    : parseLocalTavrodTargets(env, { platform, arch })
  const source = env[TAVROD_TEMPLATE_SOURCE_ENV]?.trim()
  if (source) {
    copyTemplateSource(resolve(root, source), paths.templateDir)
    verifyTemplate(paths.outDir, targets, strict)
    log(`[tavrod-template] using ${resolve(root, source)}`)
    return paths.templateDir
  }
  if (existsSync(paths.manifestPath)) {
    verifyTemplate(paths.outDir, targets, strict)
    log(`[tavrod-template] using existing ${paths.templateDir}`)
    return paths.templateDir
  }
  const fetched = fetchTavrodTemplateArtifact({
    root,
    paths,
    targets,
    env,
    run,
    log,
    artifactRepos
  })
  if (fetched) {
    return fetched
  }
  if (strict) {
    throw new Error(
      `Release packaging needs the full tavrod server template (${TAVROD_TEMPLATE_TARGETS.join(', ')}): ` +
        `${paths.templateDir} is missing and no qualified gh artifact was available.`
    )
  }
  if (!existsSync(paths.mobileWebManifest)) {
    throw new Error(
      `Refusing to package without a tavrod server template: ${paths.templateDir} is missing and ` +
        `${TAVROD_MOBILE_WEB_MANIFEST} has not been built. Run the desktop asset build first ` +
        `(pnpm build:desktop:assets), or supply a qualified template with ${TAVROD_TEMPLATE_SOURCE_ENV}.`
    )
  }
  ensureLocalPrebuilds({ root, paths, targets, env, run, log, platform, arch })
  log(`[tavrod-template] building local targets ${targets.join(', ')}`)
  run(process.execPath, [paths.buildScript, '--targets', targets.join(',')], {
    cwd: root,
    env,
    stdio: 'inherit'
  })
  verifyTemplate(paths.outDir, targets)
  return paths.templateDir
}

export function requireTavrodTemplateEnv(env = process.env) {
  return { ...env, [TAVROD_TEMPLATE_REQUIRED_ENV]: '1' }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  prepareLocalTavrodTemplate()
}
