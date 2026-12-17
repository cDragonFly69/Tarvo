import { chmodSync, mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createTavrodLinuxHomeShellFixture,
  type TavrodLinuxHomeShellFixture
} from '../testing/tavrod-linux-home-shell.fixture'
import { tavrodFallbackHome, tavrodLinuxHomeCommand } from './tavrod-linux-home'

const fixtures: TavrodLinuxHomeShellFixture[] = []

function fixture(): TavrodLinuxHomeShellFixture {
  const created = createTavrodLinuxHomeShellFixture()
  fixtures.push(created)
  return created
}

function commandFor(target: TavrodLinuxHomeShellFixture): string {
  return `${tavrodLinuxHomeCommand({ runUserRoot: target.runUserRoot, varTmp: target.varTmp, tmp: target.tmp })} printf '%s\\n' "$HOME"`
}

function selectedHome(target: TavrodLinuxHomeShellFixture, env?: NodeJS.ProcessEnv): string {
  return target.run(commandFor(target), env).trim()
}

function failure(
  target: TavrodLinuxHomeShellFixture,
  env?: NodeJS.ProcessEnv
): { status: number | null; stderr: string } {
  try {
    target.run(commandFor(target), env)
  } catch (error) {
    const failed = error as { status?: number | null; stderr?: string | Buffer }
    return { status: failed.status ?? null, stderr: String(failed.stderr ?? '') }
  }
  throw new Error('expected the Linux home selector to fail')
}

function runtimeDir(target: TavrodLinuxHomeShellFixture): string {
  return join(target.runUserRoot, String(process.getuid!()))
}

function makeRuntimeDir(target: TavrodLinuxHomeShellFixture): string {
  const runtime = runtimeDir(target)
  mkdirSync(runtime)
  chmodSync(runtime, 0o700)
  return runtime
}

afterEach(() => {
  while (fixtures.length > 0) {
    fixtures.pop()!.cleanup()
  }
})

describe.runIf(process.platform !== 'win32')('the Linux fallback home selector', () => {
  it('prefers persistent /var/tmp over /tmp and the runtime directory and creates an owner-only home there', () => {
    const target = fixture()
    makeRuntimeDir(target)
    const expected = join(target.varTmp, `tavro-${process.getuid!()}`)
    expect(selectedHome(target)).toBe(expected)
    expect(statSync(expected).mode & 0o777).toBe(0o700)
  })

  it('uses the canonical per-user runtime directory last and consistently whether or not XDG_RUNTIME_DIR is exported', () => {
    const target = fixture()
    const runtime = makeRuntimeDir(target)
    chmodSync(target.varTmp, 0o777)
    chmodSync(target.tmp, 0o777)
    const sessionXdg = join(target.root, 'session-xdg')
    mkdirSync(sessionXdg)
    chmodSync(sessionXdg, 0o700)
    const expected = join(runtime, `tavro-${process.getuid!()}`)
    expect(selectedHome(target, { XDG_RUNTIME_DIR: '' })).toBe(expected)
    rmSync(expected, { recursive: true })
    expect(selectedHome(target, { XDG_RUNTIME_DIR: sessionXdg })).toBe(expected)
  })

  it('keeps the persistent /var/tmp root whether or not XDG_RUNTIME_DIR is exported', () => {
    const target = fixture()
    makeRuntimeDir(target)
    const sessionXdg = join(target.root, 'session-xdg')
    mkdirSync(sessionXdg)
    chmodSync(sessionXdg, 0o700)
    const expected = join(target.varTmp, `tavro-${process.getuid!()}`)
    expect(selectedHome(target, { XDG_RUNTIME_DIR: '' })).toBe(expected)
    rmSync(expected, { recursive: true })
    expect(selectedHome(target, { XDG_RUNTIME_DIR: sessionXdg })).toBe(expected)
  })

  it('prefers /tmp over the runtime directory when /var/tmp is unsafe', () => {
    const target = fixture()
    makeRuntimeDir(target)
    chmodSync(target.varTmp, 0o777)
    expect(selectedHome(target)).toBe(join(target.tmp, `tavro-${process.getuid!()}`))
  })

  it.each(['symlink', 'mode', 'missing'] as const)(
    'falls back to /tmp when /var/tmp is %s',
    (kind) => {
      const target = fixture()
      if (kind === 'symlink') {
        rmSync(target.varTmp, { recursive: true })
        symlinkSync(target.tmp, target.varTmp)
      } else if (kind === 'mode') {
        chmodSync(target.varTmp, 0o777)
      } else {
        rmSync(target.varTmp, { recursive: true })
      }
      expect(selectedHome(target)).toBe(join(target.tmp, `tavro-${process.getuid!()}`))
    }
  )

  it('accepts a SELinux-tagged ls -ldn permission string through the stat fallback', () => {
    const target = fixture()
    const home = selectedHome(target, {
      TAVRO_TEST_STAT_UNAVAILABLE: '1',
      TAVRO_TEST_LS_SUFFIX: '1'
    })
    expect(home).toBe(join(target.varTmp, `tavro-${process.getuid!()}`))
  })

  it('rejects an ACL-tagged /var/tmp permission string and falls back to /tmp', () => {
    const target = fixture()
    const home = selectedHome(target, {
      TAVRO_TEST_STAT_UNAVAILABLE: '1',
      TAVRO_TEST_LS_ACL_PATHS: target.varTmp
    })
    expect(home).toBe(join(target.tmp, `tavro-${process.getuid!()}`))
  })

  it('rejects an ACL-tagged private fallback directory through the stat fallback', () => {
    const target = fixture()
    const privateDir = join(target.varTmp, `tavro-${process.getuid!()}`)
    const result = failure(target, {
      TAVRO_TEST_STAT_UNAVAILABLE: '1',
      TAVRO_TEST_LS_ACL_PATHS: privateDir
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Tavro: Unsafe fallback HOME')
    expect(result.stderr).toContain('mode=drwx------+')
  })

  it('does not glob-expand malformed stat metadata before validating it', () => {
    const target = fixture()
    const uid = process.getuid!()
    const cwd = join(target.root, 'glob-cwd')
    mkdirSync(cwd)
    writeFileSync(join(cwd, String(uid)), '')
    const output = target.run(
      commandFor(target),
      {
        TAVRO_TEST_STAT_RAW_PATH: target.varTmp,
        TAVRO_TEST_STAT_RAW_META: '41ff 700 *',
        TAVRO_TEST_LS_ACL_PATHS: target.varTmp
      },
      cwd
    )
    expect(output.trim()).toBe(join(target.tmp, `tavro-${uid}`))
  })

  it('accepts BusyBox-style stat formatting with zero-padded octal and uppercase hex', () => {
    const target = fixture()
    const home = selectedHome(target, { TAVRO_TEST_STAT_STYLE: 'busybox' })
    expect(home).toBe(join(target.varTmp, `tavro-${process.getuid!()}`))
  })

  it('fails closed with desensitized per-candidate reasons when no root is safe', () => {
    const target = fixture()
    const uid = process.getuid!()
    const runtime = makeRuntimeDir(target)
    chmodSync(runtime, 0o755)
    rmSync(target.varTmp, { recursive: true })
    symlinkSync(target.tmp, target.varTmp)
    chmodSync(target.tmp, 0o777)
    const result = failure(target)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Tavro: No safe fallback HOME')
    expect(result.stderr).toContain(
      `XDG_RUNTIME_DIR: type=directory mode=0755 owner=${uid} (expected directory mode=0700 owner=${uid})`
    )
    expect(result.stderr).toContain('/var/tmp: type=symlink')
    expect(result.stderr).toContain('/tmp: type=directory mode=0777 owner=0')
    expect(result.stderr).not.toContain(runtime)
    chmodSync(runtime, 0o700)
    const ownerResult = failure(target, {
      TAVRO_TEST_OWNER_OVERRIDES: JSON.stringify({ [runtime]: 4242 })
    })
    expect(ownerResult.status).toBe(1)
    expect(ownerResult.stderr).toContain(
      `XDG_RUNTIME_DIR: type=directory mode=0700 owner=4242 (expected directory mode=0700 owner=${uid})`
    )
  })
})

describe('tavrodFallbackHome', () => {
  it('recognizes fallback roots including the runtime directory, /var/tmp, and /tmp state directories', () => {
    expect(tavrodFallbackHome('/var/tmp/tavro-1000')).toBe('/var/tmp/tavro-1000')
    expect(tavrodFallbackHome('/var/tmp/tavro-1000/.tavro')).toBe('/var/tmp/tavro-1000')
    expect(tavrodFallbackHome('/tmp/tavro-1000/.tavro-0123abcd')).toBe('/tmp/tavro-1000')
    expect(tavrodFallbackHome('/run/user/1000/tavro-1000/.tavro')).toBe('/run/user/1000/tavro-1000')
  })

  it('rejects normal homes, unrelated state, mismatched uids, and traversal paths', () => {
    expect(tavrodFallbackHome('/home/tavro-1000')).toBeUndefined()
    expect(tavrodFallbackHome('/home/alice/tavro-1000')).toBeUndefined()
    expect(tavrodFallbackHome('/var/folders/ab/T/xdg/tavro-1000')).toBeUndefined()
    expect(tavrodFallbackHome('/tmp/runtime-user/tavro-1000')).toBeUndefined()
    expect(tavrodFallbackHome('/run/user/1000/tavro-999')).toBeUndefined()
    expect(tavrodFallbackHome('/tmp/tavro-1000/.tavro-remote')).toBeUndefined()
    expect(tavrodFallbackHome('/tmp/tavro-1000/.tavro/..')).toBeUndefined()
    expect(tavrodFallbackHome('/tmp/tavro-1000/extra')).toBeUndefined()
    expect(tavrodFallbackHome('/run/user/1000/tavro-1000/../other')).toBeUndefined()
  })
})
