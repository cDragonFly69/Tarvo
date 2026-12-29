const { spawnSync } = require('node:child_process')
const { chmodSync, existsSync, lstatSync } = require('node:fs')
const { join } = require('node:path')

const RUST_INPROCESS_FILENAME = 'tavro-rust-inprocess.wasm'

function rustRuntimeBinaryName(platform) {
  return platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
}

// electron-builder `Arch` enum: x64=1, arm64=3.
function rustRuntimeTarget(platform, archEnum) {
  const arch = { 1: 'x64', 3: 'arm64' }[archEnum]
  if (!arch || !['darwin', 'linux', 'win32'].includes(platform)) {
    throw new Error(`Unsupported tavro-rust packaging target: ${platform} ${archEnum}`)
  }
  return `${platform}-${arch}`
}

function ensureBundledRustRuntime(
  platform,
  archEnum,
  root = join(__dirname, '..'),
  run = spawnSync
) {
  const target = rustRuntimeTarget(platform, archEnum)
  const result = run(
    process.execPath,
    [join(root, 'config', 'scripts', 'native-build', 'build-rust-runtime.mjs'), '--target', target],
    { cwd: root, stdio: 'inherit' }
  )
  const expected = join(
    root,
    'native',
    'tavro-rust',
    '.build',
    target,
    rustRuntimeBinaryName(platform)
  )
  if (result.error || result.status !== 0 || !existsSync(expected)) {
    throw new Error(`The ${target} package requires a built tavro-rust runtime at ${expected}.`)
  }
  const inprocess = join(root, 'native', 'tavro-rust', '.build', 'wasm', RUST_INPROCESS_FILENAME)
  if (!existsSync(inprocess)) {
    throw new Error(`The ${target} package requires the in-process Rust module at ${inprocess}.`)
  }
}

/** Packaged path the main process resolves; macOS keeps executables beside the app binary. */
function packagedRustRuntimePath(resourcesDir, platform) {
  const name = rustRuntimeBinaryName(platform)
  return platform === 'darwin'
    ? join(resourcesDir, '..', 'MacOS', name)
    : join(resourcesDir, 'bin', name)
}

function finalizePackagedRustRuntime(resourcesDir, platform) {
  const inprocess = join(resourcesDir, RUST_INPROCESS_FILENAME)
  if (!existsSync(inprocess)) {
    throw new Error(
      `The ${platform} package is missing its in-process Rust module at ${inprocess}.`
    )
  }
  const binary = packagedRustRuntimePath(resourcesDir, platform)
  if (!existsSync(binary) || !lstatSync(binary).isFile()) {
    throw new Error(`The ${platform} package is missing its tavro-rust runtime at ${binary}.`)
  }
  if (platform !== 'win32') {
    chmodSync(binary, 0o755)
  }
  return binary
}

module.exports = { ensureBundledRustRuntime, finalizePackagedRustRuntime }
