import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const FAKE_METADATA_SCRIPT = `import { lstatSync } from 'node:fs'

const tool = process.argv[2]
const args = process.argv.slice(3)
const path = args.at(-1) ?? ''
const roots = (process.env.TAVRO_TEST_ROOT_PATHS ?? '').split(':')
const overrides = JSON.parse(process.env.TAVRO_TEST_OWNER_OVERRIDES ?? '{}')
const aclPaths = (process.env.TAVRO_TEST_LS_ACL_PATHS ?? '').split(':')

function ownerFor(stat) {
  if (Object.hasOwn(overrides, path)) return overrides[path]
  return roots.includes(path) ? 0 : stat.uid
}

function permString(mode) {
  const typeBits = mode & 0o170000
  const type = typeBits === 0o040000 ? 'd' : typeBits === 0o120000 ? 'l' : typeBits === 0o100000 ? '-' : '?'
  const bits = mode & 0o777
  const chars = [
    bits & 0o400 ? 'r' : '-',
    bits & 0o200 ? 'w' : '-',
    bits & 0o100 ? 'x' : '-',
    bits & 0o40 ? 'r' : '-',
    bits & 0o20 ? 'w' : '-',
    bits & 0o10 ? 'x' : '-',
    bits & 0o4 ? 'r' : '-',
    bits & 0o2 ? 'w' : '-',
    bits & 0o1 ? 'x' : '-'
  ]
  if (mode & 0o4000) chars[2] = bits & 0o100 ? 's' : 'S'
  if (mode & 0o2000) chars[5] = bits & 0o10 ? 's' : 'S'
  if (mode & 0o1000) chars[8] = bits & 0o1 ? 't' : 'T'
  return type + chars.join('')
}

if (tool === 'stat') {
  if (process.env.TAVRO_TEST_STAT_UNAVAILABLE === '1' || args[0] !== '-c' || args[1] !== '%f %a %u') process.exit(1)
  if (process.env.TAVRO_TEST_STAT_RAW_PATH === path && process.env.TAVRO_TEST_STAT_RAW_META) {
    process.stdout.write(process.env.TAVRO_TEST_STAT_RAW_META + '\\n')
    process.exit(0)
  }
  let stat
  try { stat = lstatSync(path) } catch { process.exit(1) }
  let hex = stat.mode.toString(16)
  let oct = (stat.mode & 0o7777).toString(8)
  if (process.env.TAVRO_TEST_STAT_STYLE === 'busybox') {
    hex = hex.toUpperCase()
    oct = oct.padStart(4, '0')
  }
  process.stdout.write(hex + ' ' + oct + ' ' + ownerFor(stat) + '\\n')
} else if (tool === 'ls') {
  if (args[0] !== '-ldn') process.exit(1)
  let stat
  try { stat = lstatSync(path) } catch { process.exit(1) }
  const suffix = (process.env.TAVRO_TEST_LS_SUFFIX === '1' ? '.' : '') + (aclPaths.includes(path) ? '+' : '')
  process.stdout.write(permString(stat.mode) + suffix + ' 1 ' + ownerFor(stat) + ' ' + stat.gid + ' 0 Jan 1 00:00 ' + path + '\\n')
} else {
  process.exit(1)
}
`

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

export type TavrodLinuxHomeShellFixture = {
  root: string
  runUserRoot: string
  varTmp: string
  tmp: string
  missingHome: string
  run(command: string, env?: NodeJS.ProcessEnv, cwd?: string): string
  cleanup(): void
}

/** Isolated candidate roots and GNU/BusyBox/ls metadata stubs for real /bin/sh probes. */
export function createTavrodLinuxHomeShellFixture(): TavrodLinuxHomeShellFixture {
  const root = mkdtempSync(join(tmpdir(), 'tavro-linux-home-'))
  const bin = join(root, 'bin')
  const runUserRoot = join(root, 'run', 'user')
  const varTmp = join(root, 'var-tmp')
  const tmp = join(root, 'tmp')
  mkdirSync(bin)
  mkdirSync(runUserRoot, { recursive: true })
  mkdirSync(varTmp)
  mkdirSync(tmp)
  chmodSync(varTmp, 0o1777)
  chmodSync(tmp, 0o1777)
  const metadataScript = join(bin, 'fake-metadata.mjs')
  writeFileSync(metadataScript, FAKE_METADATA_SCRIPT)
  for (const tool of ['stat', 'ls']) {
    const wrapper = join(bin, tool)
    writeFileSync(
      wrapper,
      `#!/bin/sh\nexec ${shellQuote(process.execPath)} ${shellQuote(metadataScript)} ${tool} "$@"\n`
    )
    chmodSync(wrapper, 0o755)
  }
  const defaultEnv = (): NodeJS.ProcessEnv => ({
    ...process.env,
    HOME: join(root, 'missing-home'),
    XDG_RUNTIME_DIR: '',
    TAVRO_DISABLE_HOME_FALLBACK: '',
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
    TAVRO_TEST_ROOT_PATHS: `${varTmp}:${tmp}`,
    TAVRO_TEST_OWNER_OVERRIDES: '{}'
  })
  return {
    root,
    runUserRoot,
    varTmp,
    tmp,
    missingHome: join(root, 'missing-home'),
    run(command, env = {}, cwd) {
      return execFileSync('/bin/sh', ['-c', command], {
        encoding: 'utf8',
        env: { ...defaultEnv(), ...env },
        ...(cwd ? { cwd } : {}),
        stdio: 'pipe'
      })
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true })
    }
  }
}
