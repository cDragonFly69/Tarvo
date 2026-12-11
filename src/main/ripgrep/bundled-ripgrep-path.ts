import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { access, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { abortSignalReason } from '../../shared/concurrency/abort-signal-reason'
import { sharedPromiseSettlementWaiters } from '../../shared/concurrency/promise-settlement-waiters'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { quotePosixShell } from '../../shared/shell/launch/shell-argument-quoting'
import {
  BUNDLED_RIPGREP_PACKAGE_BIN_DIR,
  BUNDLED_RIPGREP_RESOURCE_DIR,
  bundledRipgrepBinaryName,
  toBundledRipgrepPlatform,
  type BundledRipgrepPlatform
} from '../../shared/ripgrep/bundled-ripgrep'

/** Only unpackaged dev/test hosts may fall back to this; see bundledRipgrepCommand. */
const PATH_RIPGREP_COMMAND = 'rg'

const resolvedPaths = new Map<BundledRipgrepPlatform, string | null>()
const resolvingPaths = new Map<BundledRipgrepPlatform, Promise<string | null>>()
const contentKeys = new Map<BundledRipgrepPlatform, string | null>()

function isPackagedApp(): boolean {
  return hasAppEnvironment() && getAppEnvironment().isPackaged()
}

/** os-arch install path, including expected paths for unsupported architectures. */
function candidatePaths(platform: string): string[] {
  const binaryName = bundledRipgrepBinaryName(platform)
  const candidates: string[] = []
  if (process.resourcesPath) {
    candidates.push(join(process.resourcesPath, BUNDLED_RIPGREP_RESOURCE_DIR, platform, binaryName))
  }
  // Packaged apps must never execute checkout-provided binaries.
  if (isPackagedApp()) {
    // Plain Node tavrod lacks resourcesPath; its build places rg under the install root.
    candidates.push(
      join(getAppEnvironment().getAppPath(), BUNDLED_RIPGREP_RESOURCE_DIR, platform, binaryName)
    )
    return candidates
  }
  // Dev/test binaries live under node_modules in the checkout.
  const roots = [hasAppEnvironment() ? getAppEnvironment().getAppPath() : null, process.cwd()]
  for (const root of roots) {
    if (root) {
      candidates.push(join(root, BUNDLED_RIPGREP_PACKAGE_BIN_DIR, platform, binaryName))
    }
  }
  return candidates
}

function realpathOrSelf(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

// Hash failure must not break relay deployment; this key only gates upload.
function hashBinary(binaryPath: string | null): string | null {
  if (!binaryPath) {
    return null
  }
  try {
    return createHash('sha256').update(readFileSync(binaryPath)).digest('hex').slice(0, 16)
  } catch {
    return null
  }
}

/** Absolute path to Tavro's own ripgrep for `platform`, or null when this install lacks it. */
export function resolveBundledRipgrepPath(platform: BundledRipgrepPlatform): string | null {
  if (!resolvedPaths.has(platform)) {
    const found = candidatePaths(platform).find((path) => existsSync(path))
    // Resolve pnpm symlinks because SSH uploads reject linked paths.
    resolvedPaths.set(platform, found ? realpathOrSelf(found) : null)
  }
  return resolvedPaths.get(platform) ?? null
}

async function findBundledRipgrepPath(platform: BundledRipgrepPlatform): Promise<string | null> {
  for (const candidate of candidatePaths(platform)) {
    try {
      await access(candidate)
    } catch {
      continue
    }
    return realpath(candidate).catch(() => candidate)
  }
  return null
}

function resolveBundledRipgrepPathAsync(platform: BundledRipgrepPlatform): Promise<string | null> {
  if (resolvedPaths.has(platform)) {
    return Promise.resolve(resolvedPaths.get(platform) ?? null)
  }
  const current = resolvingPaths.get(platform)
  if (current) {
    return current
  }
  const resolving = findBundledRipgrepPath(platform)
    .then((found) => {
      // A synchronous legacy caller can finish the same lookup while this one is pending.
      if (!resolvedPaths.has(platform)) {
        resolvedPaths.set(platform, found)
      }
      return resolvedPaths.get(platform) ?? null
    })
    .finally(() => resolvingPaths.delete(platform))
  resolvingPaths.set(platform, resolving)
  return resolving
}

function commandFromInstalledPath(
  os: string,
  platform: BundledRipgrepPlatform | null,
  resolved: string | null
): string {
  if (resolved) {
    return resolved
  }
  if (!isPackagedApp()) {
    return PATH_RIPGREP_COMMAND
  }
  // Even unsupported/missing packaged builds must use an expected absolute path: bare rg lets Windows execute checkout-local rg.exe.
  return candidatePaths(platform ?? `${os}-${process.arch}`)[0] ?? PATH_RIPGREP_COMMAND
}

/** Use bundled host rg, or Linux rg for WSL; PATH fallback is dev/test only. */
export function bundledRipgrepCommand(options: { wsl?: boolean } = {}): string {
  const os = options.wsl ? 'linux' : process.platform
  const platform = toBundledRipgrepPlatform(os, process.arch)
  return commandFromInstalledPath(
    os,
    platform,
    platform ? resolveBundledRipgrepPath(platform) : null
  )
}

/** Renderer-facing searches must not synchronously probe the install or pnpm store on the main thread. */
export async function bundledRipgrepCommandAsync(
  options: { wsl?: boolean; signal?: AbortSignal; onAbort?: (signal: AbortSignal) => Error } = {}
): Promise<string> {
  const { signal, onAbort = abortSignalReason } = options
  if (signal?.aborted) {
    throw onAbort(signal)
  }
  const os = options.wsl ? 'linux' : process.platform
  const platform = toBundledRipgrepPlatform(os, process.arch)
  const pending = platform ? resolveBundledRipgrepPathAsync(platform) : Promise.resolve(null)
  const resolved = signal
    ? await sharedPromiseSettlementWaiters(pending).wait({
        signal,
        deferSettled: true,
        createAbortError: () => onAbort(signal)
      })
    : await pending
  return commandFromInstalledPath(os, platform, resolved)
}

/** Guest uname selects Linux rg architecture, which can differ from Windows Tavro; wslpath honors custom automount roots.
 * Inaccessible installs follow missing-tool handling. */
export function bundledRipgrepWslSpawnOptions(command: string): { wslShellCommand?: string } {
  const ripgrepRoot = command.replace(/[\\/][^\\/]+[\\/][^\\/]+$/, '')
  if (command === PATH_RIPGREP_COMMAND || ripgrepRoot === command) {
    return {}
  }
  return {
    wslShellCommand: `"$(d=$(wslpath -u ${quotePosixShell(ripgrepRoot)} 2>/dev/null); case "$(uname -m)" in aarch64|arm64) a=linux-arm64;; *) a=linux-x64;; esac; if [ -n "$d" ]; then printf %s "$d/$a/rg"; else printf /dev/null/tavro-ripgrep-unavailable; fi)"`
  }
}

/** Hash shipped bytes so package changes, rebuilds and signing changes invalidate SSH upload caches. */
export function bundledRipgrepContentKey(platform: BundledRipgrepPlatform): string | null {
  if (!contentKeys.has(platform)) {
    contentKeys.set(platform, hashBinary(resolveBundledRipgrepPath(platform)))
  }
  return contentKeys.get(platform) ?? null
}

// No git/readdir fallback: partial listings would hide damaged installs or security-software blocks.
export function bundledRipgrepUnavailableError(): Error {
  return new Error(
    "Tavro's bundled search tool (ripgrep) could not start. Reinstall Tavro, or allow it in your security software."
  )
}
