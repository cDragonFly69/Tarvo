import { describe, expect, it } from 'vitest'
import {
  canonicalExecutionHostId,
  parseExecutionHostId,
  parseRoutableExecutionHostId,
  UNRESOLVED_OWNER_HOST_ID
} from '../../../shared/execution-host/execution-host'
import {
  createRepoRowExecutionHostLookup,
  resolveWorktreeExecutionHost,
  type ExecutionHostOwnerRow
} from '../../../shared/execution-host/worktree-execution-host-resolution'
import {
  foldWslUncPathCaseInsensitiveParts,
  resolveWslRepoWorktreeBasePath,
  uncRouteKey
} from '../../../shared/file-access/wsl-paths'
import {
  RustRemoteBridgeError,
  parseExecutionHostIdViaRust,
  parseExecutionHostIdViaRustAsync,
  parseSshConfigViaRust,
  resolveSshConfigHomePathViaRust,
  resolveWorktreeExecutionHostViaRust,
  resolveWorktreeExecutionHostViaRustAsync,
  validateRemotePathViaRust
} from './rust-remote-ssh-bridge'
import { parseSshConfig, parseSshConfigAliasClaims } from './ssh-config-parser'
import { sshConfigMayClaimAlias } from './ssh-config-alias-claim'
import {
  RustWslPathBridgeError,
  foldWslUncPathCaseViaRust,
  isWslSharePathViaRust,
  parseWslUncPathViaRust,
  resolveWslRepoWorktreeBasePathViaRust,
  uncRouteKeyViaRust,
  wslUncDriveFsPathViaRust
} from '../../wsl/filesystem/rust-remote-wsl-bridge'
import {
  parseWindowsDriveMountPoints,
  withoutWindowsDriveMountDirs
} from '../../wsl/filesystem/wsl-guest-windows-drive-path'

describe('9.1 tavro-remote real-binary E2E & parity', () => {
  it('matches TS execution-host parsing, canonicalization, and routability invariants', async () => {
    const samples = [
      'local',
      '  ssh:prod%20box  ',
      'runtime:wsl:Ubuntu',
      'runtime:wsl%3AUbuntu',
      'ssh:a|b',
      'runtime:a|b',
      'ssh:%ZZ',
      UNRESOLVED_OWNER_HOST_ID,
      '',
      'unknown:123'
    ]

    for (const sample of samples) {
      const rust = parseExecutionHostIdViaRust(sample)
      const tsParsed = parseExecutionHostId(sample)
      expect(rust.parsed).toEqual(tsParsed)
      expect(rust.canonicalId).toBe(canonicalExecutionHostId(sample))
      expect(rust.routable).toBe(parseRoutableExecutionHostId(sample) !== null)
    }

    const asyncRes = await parseExecutionHostIdViaRustAsync('ssh:runtime-ssh-vm1')
    expect(asyncRes.parsed).toEqual({
      kind: 'ssh',
      id: 'ssh:runtime-ssh-vm1',
      targetId: 'runtime-ssh-vm1'
    })
    expect(asyncRes.isRuntimeOwnedSshTarget).toBe(true)
    expect(asyncRes.isOwnedSshTarget).toBe(true)
  })

  it('matches TS fail-closed worktree execution-host ownership routing', async () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: intentional malformed host fixture to verify fail-closed routing.
    const malformedHost = 'malformed:host' as ExecutionHostOwnerRow['executionHostId']
    const repos: ExecutionHostOwnerRow[] = [
      { id: 'repo-shared', connectionId: undefined, executionHostId: 'local' },
      { id: 'repo-shared', connectionId: 'prod', executionHostId: 'ssh:prod' },
      { id: 'repo-bad', connectionId: undefined, executionHostId: malformedHost },
      { id: 'repo-ssh', connectionId: 'bastion', executionHostId: undefined }
    ]
    const lookup = createRepoRowExecutionHostLookup(repos)

    const cases: { repoId: string; hostId?: string | null }[] = [
      { repoId: 'repo-shared' },
      { repoId: 'repo-shared', hostId: 'ssh:prod' },
      { repoId: 'repo-bad' },
      { repoId: 'repo-ssh' },
      { repoId: 'repo-missing' }
    ]

    for (const item of cases) {
      const ts = resolveWorktreeExecutionHost(lookup, item)
      const rust = resolveWorktreeExecutionHostViaRust(repos, item.repoId, item.hostId)
      if (ts.kind === 'unresolved') {
        expect(rust).toEqual(ts)
      } else {
        expect(rust.kind).toBe('resolved')
        if (rust.kind === 'resolved') {
          expect(rust.hostId).toBe(ts.hostId)
          expect(rust.connectionId).toBe(ts.connectionId)
        }
      }
    }

    const asyncResolved = await resolveWorktreeExecutionHostViaRustAsync(
      repos,
      'repo-shared',
      'ssh:prod'
    )
    expect(asyncResolved).toEqual({
      kind: 'resolved',
      hostId: 'ssh:prod',
      connectionId: 'prod',
      ownerIndex: 1
    })
  })

  it('preserves BUG-006 U+0085 whitespace semantics and OpenSSH config directives', () => {
    const cfg = [
      'Host app-1 app-2 *.wild !excluded',
      '  HostName 10.1.2.3 # inline comment',
      '  HostName 10.9.9.9',
      '  Port=2222',
      '  User deploy',
      '  ProxyCommand ssh -W %h:%p jump # keep',
      '  IdentityFile ~/.ssh/first',
      '  IdentityFile ~/.ssh/second',
      'Host nel-host',
      '  HostName host\u0085'
    ].join('\n')

    const hosts = parseSshConfigViaRust(cfg, '/home/dev', undefined, 'darwin')
    expect(hosts).toEqual([
      {
        host: 'app-1',
        hostname: '10.1.2.3',
        port: 2222,
        user: 'deploy',
        proxyCommand: 'ssh -W %h:%p jump # keep',
        identityFile: '/home/dev/.ssh/second'
      },
      {
        host: 'app-2',
        hostname: '10.1.2.3',
        port: 2222,
        user: 'deploy',
        proxyCommand: 'ssh -W %h:%p jump # keep',
        identityFile: '/home/dev/.ssh/second'
      },
      {
        host: 'nel-host',
        hostname: 'host\u0085'
      }
    ])

    // __PROGRAMDATA__ boundary check
    expect(
      resolveSshConfigHomePathViaRust(
        '__PROGRAMDATA__\\ssh\\known_hosts',
        '/home/dev',
        'C:\\ProgramData',
        'win32'
      )
    ).toBe('C:\\ProgramData\\ssh\\known_hosts')
    expect(
      resolveSshConfigHomePathViaRust(
        '__PROGRAMDATA__evil/x',
        '/home/dev',
        'C:\\ProgramData',
        'win32'
      )
    ).toBe('__PROGRAMDATA__evil/x')

    const claims = parseSshConfigAliasClaims(cfg)
    expect(sshConfigMayClaimAlias('app-1', claims)).toBe(true)
    expect(sshConfigMayClaimAlias('unmatched', claims)).toBe(true) // negated group present
    expect(sshConfigMayClaimAlias('other', parseSshConfigAliasClaims('Host *\nHost web-?\n'))).toBe(
      false
    )
    expect(parseSshConfig('Host single\n  HostName 127.0.0.1\n')[0]?.hostname).toBe('127.0.0.1')
  })

  it('enforces BUG-010 path safety for remote segments and WSL UNC/mount rules', () => {
    expect(validateRemotePathViaRust('segment', '..', 'posix').ok).toBe(false)
    expect(validateRemotePathViaRust('segment', 'CON.txt', 'windows').ok).toBe(false)
    expect(validateRemotePathViaRust('segment', 'COM\u00B2', 'windows').ok).toBe(false)
    expect(validateRemotePathViaRust('segment', 'safe-name.txt', 'windows').ok).toBe(true)

    const repo = String.raw`\\wsl.localhost\Ubuntu\home\dev\repo`
    expect(resolveWslRepoWorktreeBasePathViaRust(repo, '/home/dev/../../etc/wt')).toBe(
      resolveWslRepoWorktreeBasePath(repo, '/home/dev/../../etc/wt')
    )
    expect(resolveWslRepoWorktreeBasePathViaRust(repo, '//server/share')).toBe('//server/share')

    const unc = String.raw`\\wsl$\Ubuntu\mnt\C\Projects\App`
    expect(foldWslUncPathCaseViaRust(unc)).toBe(foldWslUncPathCaseInsensitiveParts(unc))
    expect(uncRouteKeyViaRust(unc)).toBe(uncRouteKey(unc))
    expect(parseWslUncPathViaRust(unc)).toEqual({
      distro: 'Ubuntu',
      linuxPath: '/mnt/C/Projects/App'
    })
    expect(isWslSharePathViaRust(String.raw`\\?\UNC\wsl.localhost\Ubuntu\home\dev`)).toBe(true)

    const mounts = parseWindowsDriveMountPoints(
      '/dev/sdb / ext4 rw 0 0\nC:\\134 /mnt/c drvfs rw 0 0\ndrvfs /mnt/my\\040drive 9p rw 0 0\n'
    )
    expect(mounts).toEqual(['/mnt/c', '/mnt/my drive'])
    expect(
      withoutWindowsDriveMountDirs(
        '/usr/bin:/mnt/c/Windows:/mnt/my drive/bin:/usr/local/bin',
        mounts
      )
    ).toBe('/usr/bin:/usr/local/bin')
  })

  it('fails explicitly when tavro-rust binary is missing (no silent fallback)', () => {
    const missingBinary = '/nonexistent/path/to/tavro-rust-missing'
    expect(() =>
      parseSshConfigViaRust('Host a\n', '/home/dev', undefined, 'darwin', missingBinary)
    ).toThrow(RustRemoteBridgeError)
    expect(() => parseExecutionHostIdViaRust('local', missingBinary)).toThrow(RustRemoteBridgeError)
    expect(() =>
      wslUncDriveFsPathViaRust(String.raw`\\wsl.localhost\Ubuntu\mnt\c\x`, 'win32', missingBinary)
    ).toThrow(RustWslPathBridgeError)
  })
})
