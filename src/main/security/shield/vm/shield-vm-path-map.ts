import { realpathSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

function within(path: string, root: string): boolean {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../')
}

export function mapHostPathToShieldContainer(
  hostPath: string,
  vm: { workspace: string; profile: string }
): string {
  if (!isAbsolute(hostPath)) {
    return hostPath
  }
  const canonical = (() => {
    try {
      return realpathSync(hostPath)
    } catch {
      return hostPath
    }
  })()
  for (const candidate of [canonical, hostPath]) {
    for (const [root, target] of [
      [vm.workspace, '/workspace'],
      [vm.profile, '/shield-profile']
    ] as const) {
      if (candidate === root) {
        return target
      }
      if (within(candidate, root) && candidate.startsWith(`${root}/`)) {
        return join(target, relative(root, candidate))
      }
    }
  }
  return hostPath
}

function isUnderMountedRoot(hostPath: string, vm: { workspace: string; profile: string }): boolean {
  return mapHostPathToShieldContainer(hostPath, vm) !== hostPath
}

/** Rewrites container-safe CLI flags before strict host-path validation:
 *  - `--gemini-dir <hostPath>` (Antigravity Tavro home) -> `/shield-profile/.gemini`
 *  - `--plugin-dir <hostPath>` outside workspace/profile (host-only Grok skills) -> omitted so
 *    host paths are neither leaked into the container nor rejected at startup. */
export function rewriteVmExecArgs(
  args: readonly string[],
  vm: { workspace: string; profile: string }
): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--gemini-dir' && i + 1 < args.length) {
      out.push('--gemini-dir', '/shield-profile/.gemini')
      i += 1
      continue
    }
    if (arg.startsWith('--gemini-dir=')) {
      out.push('--gemini-dir=/shield-profile/.gemini')
      continue
    }
    if (arg === '--plugin-dir' && i + 1 < args.length) {
      const next = args[i + 1]
      if (isUnderMountedRoot(next, vm)) {
        out.push('--plugin-dir', mapHostPathToShieldContainer(next, vm))
      }
      i += 1
      continue
    }
    if (arg.startsWith('--plugin-dir=')) {
      const value = arg.slice('--plugin-dir='.length)
      if (isUnderMountedRoot(value, vm)) {
        out.push(`--plugin-dir=${mapHostPathToShieldContainer(value, vm)}`)
      }
      continue
    }
    out.push(arg)
  }
  return out
}
