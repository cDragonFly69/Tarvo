import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  RUST_INPROCESS_FILENAME,
  tavrodRustRuntimeFilename
} from '../../shared/remote-runtime/tavrod-distribution/tavrod-artifacts'

export function rustRuntimeBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
}

export function resolveRustRuntimePath(platform: NodeJS.Platform = process.platform): string {
  const override = process.env.TAVRO_RUST_RUNTIME_PATH?.trim()
  if (override) {
    return override
  }
  const binary = rustRuntimeBinaryName(platform)
  const app = getAppEnvironment()
  if (!app.isPackaged()) {
    return join(app.getAppPath(), 'native/tavro-rust/.build', `${platform}-${process.arch}`, binary)
  }
  if (process.resourcesPath) {
    return platform === 'darwin'
      ? join(process.resourcesPath, '..', 'MacOS', binary)
      : join(process.resourcesPath, 'bin', binary)
  }
  return join(app.getAppPath(), ...tavrodRustRuntimeFilename(platform).split('/'))
}

export function resolveRustInprocessModulePath(): string {
  const app = getAppEnvironment()
  if (!app.isPackaged()) {
    return join(app.getAppPath(), 'native/tavro-rust/.build/wasm', RUST_INPROCESS_FILENAME)
  }
  return join(process.resourcesPath || app.getAppPath(), RUST_INPROCESS_FILENAME)
}
