import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** Resolves `..` and symlinks. A missing final component keeps the real parent, so a link cannot pretend to stay inside a mount. */
function canonicalPath(input: string): string {
  let current = resolve(input)
  const suffix: string[] = []
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      const real = realpathSync(current)
      return suffix.reduceRight((path, name) => join(path, name), real)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        break
      }
      const parent = dirname(current)
      if (parent === current) {
        break
      }
      suffix.push(basename(current))
      current = parent
    }
  }
  return resolve(input)
}

function isAtOrInside(root: string, target: string): boolean {
  if (target === root) {
    return true
  }
  const rel = relative(root, target)
  return rel.length > 0 && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

export function mapHostPathToShieldContainer(
  hostPath: string,
  vm: { workspace: string; profile: string }
): string {
  if (!isAbsolute(hostPath)) {
    return hostPath
  }
  const canonical = canonicalPath(hostPath)
  for (const [root, target] of [
    [vm.workspace, '/workspace'],
    [vm.profile, '/shield-profile']
  ] as const) {
    const canonicalRoot = canonicalPath(root)
    if (canonical === canonicalRoot) {
      return target
    }
    if (isAtOrInside(canonicalRoot, canonical) && canonical.startsWith(`${canonicalRoot}/`)) {
      return join(target, relative(canonicalRoot, canonical))
    }
  }
  return hostPath
}

/** Existing paths are judged only after realpath. A symlink whose target leaves the mount is outside, even when its spelling stays inside. */
function isUnderMountedRoot(hostPath: string, vm: { workspace: string; profile: string }): boolean {
  if (!isAbsolute(hostPath)) {
    return false
  }
  const canonical = canonicalPath(hostPath)
  return [vm.workspace, vm.profile].some((root) => isAtOrInside(canonicalPath(root), canonical))
}

const MAPPED_DIR_FLAGS = [
  '--plugin-dir',
  '--plugin-dir-no-mcp',
  '--add-dir',
  '--project-config-root'
] as const
const STAGED_FILE_FLAGS = ['--settings', '--mcp-config', '--managed-settings'] as const
const PATH_FLAGS = [...MAPPED_DIR_FLAGS, ...STAGED_FILE_FLAGS]
const STAGED_FILE_LIMIT = 1_048_576

function flagValue(arg: string, flag: string): { inline: boolean; value: string } | null {
  if (arg === flag) {
    return { inline: false, value: '' }
  }
  const prefix = `${flag}=`
  if (arg.startsWith(prefix)) {
    return { inline: true, value: arg.slice(prefix.length) }
  }
  return null
}

function matchingFlag(arg: string): string | null {
  return PATH_FLAGS.find((flag) => flagValue(arg, flag)) ?? null
}

function isJsonDocument(hostPath: string): boolean {
  try {
    JSON.parse(readFileSync(hostPath, 'utf8'))
    return true
  } catch {
    return false
  }
}

/** Copies a host-only settings file into the mounted profile. Returns the container path, or null
 *  when the file is missing, not a regular file, not JSON, or too large — the flag is then dropped. */
function stageConfigFile(
  hostPath: string,
  vm: { workspace: string; profile: string }
): string | null {
  if (!isAbsolute(hostPath)) {
    return hostPath
  }
  if (isUnderMountedRoot(hostPath, vm)) {
    return mapHostPathToShieldContainer(hostPath, vm)
  }
  try {
    const info = lstatSync(hostPath)
    if (!info.isFile() || info.size > STAGED_FILE_LIMIT || !isJsonDocument(hostPath)) {
      return null
    }
    const stagedDir = join(vm.profile, 'staged')
    mkdirSync(stagedDir, { recursive: true, mode: 0o700 })
    const name = `${createHash('sha256').update(hostPath).digest('hex').slice(0, 16)}.json`
    const dest = join(stagedDir, name)
    copyFileSync(hostPath, dest)
    chmodSync(dest, 0o600)
    return mapHostPathToShieldContainer(dest, vm)
  } catch {
    return null
  }
}

function rewritePathFlag(
  flag: string,
  value: string,
  vm: { workspace: string; profile: string }
): string | null {
  if ((STAGED_FILE_FLAGS as readonly string[]).includes(flag)) {
    return stageConfigFile(value, vm)
  }
  if (!isAbsolute(value)) {
    return value
  }
  if (!isUnderMountedRoot(value, vm)) {
    return null
  }
  return mapHostPathToShieldContainer(value, vm)
}

export function containerWorkdir(
  cwd: string | undefined,
  vm: { workspace: string; profile: string }
): string | undefined {
  if (!cwd || !isAbsolute(cwd)) {
    return undefined
  }
  const mapped = mapHostPathToShieldContainer(cwd, vm)
  if (
    mapped === '/workspace' ||
    mapped.startsWith('/workspace/') ||
    mapped === '/shield-profile' ||
    mapped.startsWith('/shield-profile/')
  ) {
    return mapped
  }
  return undefined
}

/** Rewrites container-safe CLI flags before strict host-path validation:
 *  - `--gemini-dir <hostPath>` (Antigravity Tavro home) -> `/shield-profile/.gemini`
 *  - `--plugin-dir` / `--plugin-dir-no-mcp` / `--add-dir` / `--project-config-root` under a mount -> `/workspace` or `/shield-profile`; anything else is omitted
 *  - `--settings` / `--mcp-config` / `--managed-settings` under a mount are mapped; a host-only JSON file is copied into the profile first
 *  Host paths outside the mounts are never passed through. */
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
    const flag = matchingFlag(arg)
    if (flag) {
      const parsed = flagValue(arg, flag)
      const value = parsed?.inline ? parsed.value : args[i + 1]
      if (!parsed?.inline) {
        i += 1
      }
      if (value === undefined) {
        continue
      }
      const rewritten = rewritePathFlag(flag, value, vm)
      if (rewritten === null) {
        continue
      }
      out.push(parsed?.inline ? `${flag}=${rewritten}` : flag)
      if (!parsed?.inline) {
        out.push(rewritten)
      }
      continue
    }
    out.push(arg)
  }
  return out
}
