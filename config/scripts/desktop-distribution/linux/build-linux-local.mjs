#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import {
  TAVROD_TEMPLATE_VERIFY_TARGETS_ENV,
  parseLocalTavrodTargets,
  prepareLocalTavrodTemplate,
  requireTavrodTemplateEnv
} from '../../tavrod-distribution/template/local-tavrod-template-provisioning.mjs'

const SUPPORTED_ARCHES = new Set(['x64', 'arm64'])

/** Select the local Linux package architecture without relying on builder defaults. */
export function resolveLinuxBuildArch({
  platform = process.platform,
  hostArch = process.arch,
  requestedArch = process.env.TAVRO_LINUX_BUILD_ARCH
} = {}) {
  const arch = requestedArch ?? (platform === 'linux' ? hostArch : 'x64')
  if (!SUPPORTED_ARCHES.has(arch)) {
    throw new Error(
      `Unsupported Linux build architecture: ${arch}. Use TAVRO_LINUX_BUILD_ARCH=x64|arm64.`
    )
  }
  return arch
}

export function buildLinuxElectronBuilderArgs(arch, extraArgs = []) {
  if (!SUPPORTED_ARCHES.has(arch)) {
    throw new Error(`Unsupported Linux build architecture: ${arch}`)
  }
  return [
    'exec',
    'electron-builder',
    '--config',
    'config/electron-builder.config.cjs',
    '--linux',
    'AppImage',
    'deb',
    'rpm',
    `--${arch}`,
    ...extraArgs
  ]
}

export function runLocalLinuxBuild({
  arch = resolveLinuxBuildArch(),
  extraArgs = [],
  environment = process.env,
  execFile = execFileSync,
  prepareTemplate = prepareLocalTavrodTemplate,
  platform = process.platform,
  cwd = resolve(import.meta.dirname, '../../../..')
} = {}) {
  const env = { ...environment }
  if (arch === 'arm64') {
    env.TAVRO_LINUX_ARM64_RELEASE = '1'
  } else {
    delete env.TAVRO_LINUX_ARM64_RELEASE
  }
  const targets = parseLocalTavrodTargets(env)
  prepareTemplate({ root: cwd, env, targets })
  const pnpm = platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
  execFile(pnpm, buildLinuxElectronBuilderArgs(arch, extraArgs), {
    cwd,
    env: {
      ...requireTavrodTemplateEnv(env),
      [TAVROD_TEMPLATE_VERIFY_TARGETS_ENV]: targets.join(',')
    },
    stdio: 'inherit'
  })
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  runLocalLinuxBuild({ extraArgs: process.argv.slice(2) })
}
