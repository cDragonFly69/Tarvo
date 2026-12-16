import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  TAVROD_TEMPLATE_VERIFY_TARGETS_ENV,
  parseLocalTavrodTargets,
  prepareLocalTavrodTemplate,
  requireTavrodTemplateEnv
} from '../../tavrod-distribution/template/local-tavrod-template-provisioning.mjs'

export function createLocalBuildVersion(baseVersion, timestamp, commit) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(baseVersion)) {
    throw new Error(`Package version is not valid semver: ${baseVersion}`)
  }
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
    throw new Error('Local build timestamp is invalid.')
  }
  const sanitizedCommit = commit.replace(/[^0-9A-Za-z-]/g, '').slice(0, 12)
  if (!sanitizedCommit) {
    throw new Error('Git commit identity is empty.')
  }
  const suffix = `local.${timestamp}.${sanitizedCommit}`
  return baseVersion.includes('-') ? `${baseVersion}.${suffix}` : `${baseVersion}-${suffix}`
}

export function getLocalBuildIdentity(cwd = resolve('.')) {
  const packageJson = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'))
  const commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    cwd,
    encoding: 'utf8'
  }).trim()
  return {
    commit,
    version: createLocalBuildVersion(packageJson.version, Date.now(), commit)
  }
}

export function buildLocalMacEnvironment(identity, env = process.env, targets) {
  return {
    ...requireTavrodTemplateEnv(env),
    [TAVROD_TEMPLATE_VERIFY_TARGETS_ENV]: (targets ?? parseLocalTavrodTargets(env)).join(','),
    TAVRO_BUILD_COMMIT: identity.commit,
    TAVRO_LOCAL_BUILD_VERSION: identity.version
  }
}

export function runLocalMacBuild({
  args = process.argv.slice(2),
  env = process.env,
  cwd = process.cwd(),
  getIdentity = () => getLocalBuildIdentity(cwd),
  prepareTemplate = prepareLocalTavrodTemplate,
  execFile = execFileSync
} = {}) {
  const identity = getIdentity()
  const targets = parseLocalTavrodTargets(env)
  console.log(`[build:mac] local update version ${identity.version}`)
  prepareTemplate({ root: cwd, env, targets })
  execFile(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    [
      'exec',
      'electron-builder',
      '--config',
      'config/electron-builder.config.cjs',
      '--mac',
      ...args
    ],
    {
      cwd,
      env: buildLocalMacEnvironment(identity, env, targets),
      stdio: 'inherit'
    }
  )
  return identity
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  runLocalMacBuild()
}
