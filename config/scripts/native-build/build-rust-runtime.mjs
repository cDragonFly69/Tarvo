#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { RUST_INPROCESS_FILENAME } from '../../../src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts'

const RUST_TRIPLE_BY_TARGET = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
  'linux-x64': 'x86_64-unknown-linux-gnu',
  'linux-arm64-glibc': 'aarch64-unknown-linux-gnu',
  'linux-x64-glibc': 'x86_64-unknown-linux-gnu',
  'linux-x64-glibc217': 'x86_64-unknown-linux-gnu',
  'linux-arm64-musl': 'aarch64-unknown-linux-musl',
  'linux-x64-musl': 'x86_64-unknown-linux-musl',
  'win32-arm64': 'aarch64-pc-windows-msvc',
  'win32-x64': 'x86_64-pc-windows-msvc'
}

export function rustRuntimeBinaryName(platform = process.platform) {
  return platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
}

export function rustRuntimeOutputPath(root, target = `${process.platform}-${process.arch}`) {
  const platform = target.split('-')[0]
  return join(root, 'native', 'tavro-rust', '.build', target, rustRuntimeBinaryName(platform))
}

function resolveCargoInvocation() {
  const env = { ...process.env }
  const binary = process.platform === 'win32' ? 'cargo.exe' : 'cargo'
  const candidates = [
    process.env.CARGO,
    join(homedir(), '.cargo', 'bin', binary),
    '/private/tmp/tavro-rust-toolchain/cargo/bin/cargo'
  ].filter(Boolean)

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      if (candidate.startsWith('/private/tmp/tavro-rust-toolchain/')) {
        env.CARGO_HOME ??= '/private/tmp/tavro-rust-toolchain/cargo'
        env.RUSTUP_HOME ??= '/private/tmp/tavro-rust-toolchain/rustup'
        env.PATH = `${dirname(candidate)}:${env.PATH ?? ''}`
      }
      return { command: candidate, env }
    }
  }

  const probe = spawnSync(binary, ['--version'], { stdio: 'ignore', env })
  if (!probe.error && probe.status === 0) {
    return { command: binary, env }
  }
  throw new Error(
    'Rust cargo toolchain not found. Install rustup/cargo or set CARGO to build native/tavro-rust.'
  )
}

function collectSourceFiles(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'target' || entry.name === '.build' || entry.name === '.git') {
      continue
    }
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      collectSourceFiles(full, out)
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.rs') || entry.name === 'Cargo.toml' || entry.name === 'Cargo.lock')
    ) {
      out.push(full)
    }
  }
}

export function rustRuntimeFingerprint(root, target) {
  const crateRoot = join(root, 'native', 'tavro-rust')
  const files = []
  collectSourceFiles(crateRoot, files)
  files.push(join(root, 'config', 'scripts', 'native-build', 'build-rust-runtime.mjs'))
  files.sort()

  const hash = createHash('sha256')
  hash.update(`target:${target}\n`)
  for (const file of files) {
    hash.update(file.slice(root.length))
    hash.update('\0')
    hash.update(readFileSync(file))
    hash.update('\0')
  }
  return hash.digest('hex')
}

const INPROCESS_TRIPLE = 'wasm32-unknown-unknown'

export function rustInprocessOutputPath(root) {
  return join(root, 'native', 'tavro-rust', '.build', 'wasm', RUST_INPROCESS_FILENAME)
}

function ensureInprocessTarget(cargo, env) {
  const beside = (name) => {
    const local = join(dirname(cargo), process.platform === 'win32' ? `${name}.exe` : name)
    return existsSync(local) ? local : name
  }
  const probe = spawnSync(
    beside('rustc'),
    ['--print', 'target-libdir', '--target', INPROCESS_TRIPLE],
    { env, encoding: 'utf8' }
  )
  if (probe.status === 0 && existsSync(probe.stdout.trim())) {
    return
  }
  const added = spawnSync(beside('rustup'), ['target', 'add', INPROCESS_TRIPLE], {
    env,
    stdio: 'inherit'
  })
  if (added.error || added.status !== 0) {
    throw new Error(
      `Rust target ${INPROCESS_TRIPLE} is missing. Run: rustup target add ${INPROCESS_TRIPLE}`
    )
  }
}

/** One WebAssembly file serves every platform, so it is built apart from the per-target binary. */
export function buildRustInprocessModule({
  root = resolve(import.meta.dirname, '../../..'),
  force = false
} = {}) {
  const output = rustInprocessOutputPath(root)
  const stamp = `${output}.sha256`
  const fingerprint = rustRuntimeFingerprint(root, INPROCESS_TRIPLE)
  if (
    !force &&
    existsSync(output) &&
    existsSync(stamp) &&
    readFileSync(stamp, 'utf8').trim() === fingerprint
  ) {
    return output
  }
  const crateRoot = join(root, 'native', 'tavro-rust')
  const { command, env } = resolveCargoInvocation()
  ensureInprocessTarget(command, env)
  console.log('[rust-runtime] building the in-process WebAssembly module...')
  const result = spawnSync(
    command,
    [
      'build',
      '--release',
      '--locked',
      '-p',
      'tavro-inprocess',
      '--target',
      INPROCESS_TRIPLE,
      '--config',
      'profile.release.lto="fat"',
      '--config',
      'profile.release.strip=true'
    ],
    { cwd: crateRoot, env, stdio: 'inherit' }
  )
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`cargo build failed for tavro-inprocess with exit ${result.status}`)
  }
  const targetDir = resolve(crateRoot, env.CARGO_TARGET_DIR ?? 'target')
  mkdirSync(dirname(output), { recursive: true })
  copyFileSync(join(targetDir, INPROCESS_TRIPLE, 'release', 'tavro_inprocess.wasm'), output)
  writeFileSync(stamp, `${fingerprint}\n`, 'utf8')
  return output
}

export function buildRustRuntime({
  root = resolve(import.meta.dirname, '../../..'),
  target = `${process.platform}-${process.arch}`,
  force = false
} = {}) {
  const hostTarget = `${process.platform}-${process.arch}`
  const platform = target.split('-')[0]
  const output = rustRuntimeOutputPath(root, target)
  const stamp = `${output}.sha256`
  const fingerprint = rustRuntimeFingerprint(root, target)

  if (
    !force &&
    existsSync(output) &&
    statSync(output).isFile() &&
    existsSync(stamp) &&
    readFileSync(stamp, 'utf8').trim() === fingerprint
  ) {
    return output
  }

  const crateRoot = join(root, 'native', 'tavro-rust')
  const { command, env } = resolveCargoInvocation()
  const args = ['build', '--release', '--locked', '-p', 'tavro-rust']
  const crossTriple = target !== hostTarget ? RUST_TRIPLE_BY_TARGET[target] : null
  if (target !== hostTarget) {
    if (!crossTriple) {
      throw new Error(`Unsupported tavro-rust cross target: ${target}`)
    }
    args.push('--target', crossTriple)
  }

  if (target === 'linux-x64-glibc217') {
    const rustflags =
      env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? env.RUSTFLAGS?.split(/\s+/) ?? []
    env.CARGO_ENCODED_RUSTFLAGS = [
      ...rustflags.filter(Boolean),
      '-C',
      'target-feature=+crt-static'
    ].join('\x1f')
  }

  if (target === 'linux-x64-glibc217') {
    const rustflags =
      env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? env.RUSTFLAGS?.split(/\s+/) ?? []
    env.CARGO_ENCODED_RUSTFLAGS = [
      ...rustflags.filter(Boolean),
      '-C',
      'target-feature=+crt-static'
    ].join('\x1f')
  }

  console.log(`[rust-runtime] building tavro-rust (${target})...`)
  const result = spawnSync(command, args, { cwd: crateRoot, env, stdio: 'inherit' })
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`cargo build failed for tavro-rust (${target}) with exit ${result.status}`)
  }

  const binaryName = rustRuntimeBinaryName(platform)
  const targetDir = resolve(crateRoot, env.CARGO_TARGET_DIR ?? 'target')
  const builtPath = crossTriple
    ? join(targetDir, crossTriple, 'release', binaryName)
    : join(targetDir, 'release', binaryName)
  if (!existsSync(builtPath)) {
    throw new Error(`Expected built Rust binary at ${builtPath}`)
  }

  mkdirSync(dirname(output), { recursive: true })
  copyFileSync(builtPath, output)
  if (platform !== 'win32') {
    chmodSync(output, 0o755)
  }
  writeFileSync(stamp, `${fingerprint}\n`, 'utf8')
  return output
}

export function ensureHostRustRuntime(root = resolve(import.meta.dirname, '../../..')) {
  buildRustInprocessModule({ root })
  return buildRustRuntime({ root, target: `${process.platform}-${process.arch}` })
}

function readArg(name) {
  const index = process.argv.indexOf(name)
  return index !== -1 ? process.argv[index + 1] : undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = readArg('--target') ?? `${process.platform}-${process.arch}`
  const force = process.argv.includes('--force')
  for (const out of [buildRustRuntime({ target, force }), buildRustInprocessModule({ force })]) {
    console.log(`[rust-runtime] ready: ${out}`)
  }
}
