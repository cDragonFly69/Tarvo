import { chmodSync, mkdirSync, rmSync, statSync, symlinkSync } from 'node:fs'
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
  return `${tavrodLinuxHomeCommand({ varTmp: target.varTmp, tmp: target.tmp })} printf '%s\\n' "$HOME"`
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

afterEach(() => {
  while (fixtures.length > 0) {
    fixtures.pop()!.cleanup()
  }
})

describe.runIf(process.platform !== 'win32')('the Linux fallback home selector', () => {
  it('prefers a private XDG_RUNTIME_DIR and creates an owner-only home there', () => {
    const target = fixture()
    const xdg = join(target.root, 'xdg-runtime')
    mkdirSync(xdg)
    chmodSync(xdg, 0o700)
    const home = selectedHome(target, { XDG_RUNTIME_DIR: xdg })
    const expected = join(xdg, `tavro-${process.getuid!()}`)
    expect(home).toBe(expected)
    expect(statSync(expected).mode & 0o777).toBe(0o700)
  })

  it('ignores an XDG_RUNTIME_DIR with the wrong owner or mode and uses /var/tmp', () => {
    const target = fixture()
    const xdg = join(target.root, 'xdg-runtime')
    mkdirSync(xdg)
    chmodSync(xdg, 0o755)
    const expected = join(target.varTmp, `tavro-${process.getuid!()}`)
    expect(selectedHome(target, { XDG_RUNTIME_DIR: xdg })).toBe(expected)
    rmSync(expected, { recursive: true })
    chmodSync(xdg, 0o700)
    expect(
      selectedHome(target, {
        XDG_RUNTIME_DIR: xdg,
        TAVRO_TEST_OWNER_OVERRIDES: JSON.stringify({ [xdg]: 4242 })
      })
    ).toBe(expected)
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

  it('accepts BusyBox-style stat formatting with zero-padded octal and uppercase hex', () => {
    const target = fixture()
    const home = selectedHome(target, { TAVRO_TEST_STAT_STYLE: 'busybox' })
    expect(home).toBe(join(target.varTmp, `tavro-${process.getuid!()}`))
  })

  it('fails closed with desensitized per-candidate reasons when no root is safe', () => {
    const target = fixture()
    const uid = process.getuid!()
    const xdg = join(target.root, 'xdg-runtime')
    mkdirSync(xdg)
    chmodSync(xdg, 0o755)
    rmSync(target.varTmp, { recursive: true })
    symlinkSync(target.tmp, target.varTmp)
    chmodSync(target.tmp, 0o777)
    const result = failure(target, { XDG_RUNTIME_DIR: xdg })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Tavro: No safe fallback HOME')
    expect(result.stderr).toContain(
      `XDG_RUNTIME_DIR: type=directory mode=0755 owner=${uid} (expected directory mode=0700 owner=${uid})`
    )
    expect(result.stderr).toContain('/var/tmp: type=symlink')
    expect(result.stderr).toContain('/tmp: type=directory mode=0777 owner=0')
    expect(result.stderr).not.toContain(xdg)
  })
})

describe('tavrodFallbackHome', () => {
  it('recognizes fallback roots including XDG, /var/tmp, and /tmp state directories', () => {
    expect(tavrodFallbackHome('/var/tmp/tavro-1000')).toBe('/var/tmp/tavro-1000')
    expect(tavrodFallbackHome('/var/tmp/tavro-1000/.tavro')).toBe('/var/tmp/tavro-1000')
    expect(tavrodFallbackHome('/tmp/tavro-1000/.tavro-0123abcd')).toBe('/tmp/tavro-1000')
    expect(tavrodFallbackHome('/run/user/1000/tavro-1000/.tavro')).toBe('/run/user/1000/tavro-1000')
    expect(tavrodFallbackHome('/tmp/runtime-user/tavro-1000')).toBe('/tmp/runtime-user/tavro-1000')
  })

  it('rejects normal homes, unrelated state, and traversal paths', () => {
    expect(tavrodFallbackHome('/home/alice')).toBeUndefined()
    expect(tavrodFallbackHome('/home/alice/.tavro')).toBeUndefined()
    expect(tavrodFallbackHome('/var/folders/ab/T/xdg/tavro-1000')).toBe(
      '/var/folders/ab/T/xdg/tavro-1000'
    )
    expect(tavrodFallbackHome('/tmp/tavro-1000/.tavro-remote')).toBeUndefined()
    expect(tavrodFallbackHome('/tmp/tavro-1000/.tavro/..')).toBeUndefined()
    expect(tavrodFallbackHome('/tmp/tavro-1000/extra')).toBeUndefined()
    expect(tavrodFallbackHome('/run/user/1000/tavro-1000/../other')).toBeUndefined()
  })
})
