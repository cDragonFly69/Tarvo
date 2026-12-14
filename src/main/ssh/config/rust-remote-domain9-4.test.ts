import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { afterAll, describe, expect, it } from 'vitest'
import type { SFTPWrapper } from 'ssh2'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import {
  MANAGED_TAVROD_FENCED_DETAIL,
  MANAGED_TAVROD_NOT_ACTIVATED_DETAIL
} from '../../managed-server/lifecycle/tavrod-managed-serving'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../../rust-runtime/rust-runtime-path'
import { DirectoryTransferBudget } from '../file-transfer/ssh-directory-transfer-budget'
import { sftpSessionClosedError } from '../file-transfer/ssh-file-transfer-abort'
import { resolveSftpTransferPath } from '../file-transfer/sftp/sftp-namespace-resolution'
import {
  managedResultAfterUpdate,
  unservedManagedResult
} from '../host-server/managed-server-serving-gate'
import { boundedDetail, setupFailure } from '../host-server/ssh-host-server-setup-failure'
import {
  isSshHostKeptForBridgedTerminals,
  isSshHostServed
} from '../host-server/ssh-host-server-status'
import { buildPlainSshTerminalArgs } from '../plain-ssh-terminal/plain-ssh-terminal-args'
import {
  MessageType,
  encodeFrame,
  encodeKeepAliveFrame,
  parseJsonRpcMessage
} from '../protocol/remote-frame-protocol'
import {
  buildForwardProcessSshArgs,
  buildSshArgs,
  isOpenSshConfigBackedTarget
} from '../system-transport/system-ssh-args'
import { RustRemoteBridgeError } from './rust-remote-ssh-bridge'
import {
  buildPosixBrowseCommandViaRust,
  buildWindowsBrowseScriptViaRust,
  disposeRemoteBridgeWorker,
  isPosixCommandNotFoundViaRust,
  parseRemoteBrowseOutputViaRust,
  transferBudgetRecordViaRust,
  validateSftpNamespaceMappingViaRust
} from './rust-remote-ssh-files-bridge'
import {
  buildPlainSshTerminalArgsViaRust,
  decodeBinaryFramesViaRust
} from './rust-remote-ssh-terminal-bridge'
import {
  classifyRemoteRuntimeErrorViaRust,
  classifySetupFailureViaRust
} from './rust-remote-ssh-recovery-bridge'

function resolveBuiltRustBinary(): string {
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

afterAll(() => {
  disposeRemoteBridgeWorker()
})

describe('9.4 tavro-remote files, terminal bridge, and daemon recovery real-binary E2E', () => {
  it('declares all 9.4 capabilities alongside 9.1–9.3 in tavro-rust capabilities', () => {
    const bin = resolveBuiltRustBinary()
    const result = runProcessSync({
      program: bin,
      args: ['capabilities'],
      timeoutMs: 10_000
    })
    expect(result.code).toBe(0)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: capabilities JSON schema
    const parsed = JSON.parse(result.stdout) as { implemented: string[] }
    expect(parsed.implemented).toEqual(
      expect.arrayContaining([
        'remote.execution-host-routing',
        'remote.ssh-config',
        'remote.ssh-include-expand',
        'remote.ssh-identity-tokens',
        'remote.ssh-host-keys',
        'remote.ssh-posix-command-wrap',
        'remote.ssh-reconnect-ladder',
        'remote.ssh-reconnect-errors',
        'remote.ssh-host-sleep-hold',
        'remote.ssh-mux-scheduler',
        'remote.ssh-remote-files',
        'remote.ssh-terminal-args',
        'remote.ssh-frame-protocol',
        'remote.ssh-daemon-recovery',
        'remote.wsl-paths'
      ])
    )
  })

  it('plans POSIX/Windows directory browse commands, parses output, and enforces transfer budget', async () => {
    const posixCmd = await buildPosixBrowseCommandViaRust('~/my projects')
    expect(posixCmd).toContain(`cd "$HOME"/'my projects' && pwd && `)

    const winRootScript = await buildWindowsBrowseScriptViaRust('/')
    expect(winRootScript).toContain('Get-PSDrive -PSProvider FileSystem')

    const winDirScript = await buildWindowsBrowseScriptViaRust('/C:/Users/me')
    expect(winDirScript).toContain(`$dir = 'C:/Users/me'`)

    const parsed = await parseRemoteBrowseOutputViaRust(
      '/home/me\r\nfile10.txt\r\nfile2.txt\r\n./\r\n../\r\n项目/\r\nalpha/\r\n',
      '',
      0,
      'posix'
    )
    expect(parsed.ok).toBe(true)
    expect(parsed.resolvedPath).toBe('/home/me')
    expect(parsed.entries).toEqual([
      { name: 'alpha', isDirectory: true },
      { name: '项目', isDirectory: true },
      { name: 'file2.txt', isDirectory: false },
      { name: 'file10.txt', isDirectory: false }
    ])
    expect(await isPosixCommandNotFoundViaRust(127)).toBe(true)
    expect(await isPosixCommandNotFoundViaRust(1)).toBe(false)

    const budget = new DirectoryTransferBudget()
    const charged = budget.record(['/home/me/a.txt'], 1)
    expect(charged).toBe(256 + '/home/me/a.txt'.length * 2)
    expect(() => budget.record(['/home/me/deep'], 257)).toThrow(/Folder transfer plan is too large/)
    budget.release(charged, 1)
  })

  it('resolves SFTP namespace redirects only with proven shell absence and candidate presence', async () => {
    const mapping = {
      homeRelativeNamespaceRoot: '.tavro',
      homeRelativePath: '.tavro/bin/tavrod',
      shellProbePath: '/var/services/homes/alice/.tavro/.marker',
      homeRelativeProbePath: '.tavro/.marker'
    }

    const fakeSftp = {
      realpath: (_path: string, cb: (err: Error | null, resolved: string) => void) => {
        cb(null, '/homes/alice/')
      },
      lstat: (path: string, cb: (err: (Error & { code?: number }) | null) => void) => {
        if (path === '/var/services/homes/alice/.tavro/.marker') {
          cb(Object.assign(new Error('not found'), { code: 2 }))
          return
        }
        if (path === '/homes/alice/.tavro/.marker') {
          cb(null)
          return
        }
        cb(Object.assign(new Error('denied'), { code: 3 }))
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test double implements realpath/lstat
    } as unknown as SFTPWrapper

    const redirected = await resolveSftpTransferPath(
      fakeSftp,
      '/var/services/homes/alice/.tavro/bin/tavrod',
      mapping
    )
    expect(redirected).toBe('/homes/alice/.tavro/bin/tavrod')

    await expect(
      resolveSftpTransferPath(fakeSftp, '/var/services/homes/alice/.tavro/other', mapping)
    ).rejects.toThrow(/share one home-relative suffix/)
  })

  it('builds system/plain/forward SSH args and round-trips relay binary frames via Rust', () => {
    const manual: SshTarget = {
      id: 't1',
      label: 'prod',
      source: 'manual',
      host: '203.0.113.10',
      port: 2222,
      username: 'ops',
      identityFile: '/tmp/id_ed25519',
      jumpHost: 'bastion.example.com'
    }
    expect(isOpenSshConfigBackedTarget(manual)).toBe(false)
    expect(buildPlainSshTerminalArgs(manual)).toEqual([
      '-p',
      '2222',
      '-i',
      '/tmp/id_ed25519',
      '-J',
      'bastion.example.com',
      '--',
      'ops@203.0.113.10'
    ])

    const sysArgs = buildSshArgs(manual, {
      nonInteractive: true,
      disableControlMaster: true,
      keepAlive: true
    })
    expect(sysArgs).toContain('BatchMode=yes')
    expect(sysArgs).toContain('-T')
    expect(sysArgs).toContain('-S')
    expect(sysArgs).toContain('none')
    expect(sysArgs).toContain('ServerAliveInterval=15')

    const fwdArgs = buildForwardProcessSshArgs(manual, {
      loopbackRoute: { localPort: 12345, hostKeyAlias: 'alias' }
    })
    expect(fwdArgs).toContain('-S')
    expect(fwdArgs.join(' ')).not.toContain('HostName=127.0.0.1')

    const payload = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }), 'utf8')
    const encoded = encodeFrame(MessageType.Regular, 42, 7, payload)
    const keepalive = encodeKeepAliveFrame(43, 7)
    const decoded = decodeBinaryFramesViaRust(Buffer.concat([encoded, keepalive]))
    expect(decoded.errors).toEqual([])
    expect(decoded.remaining.length).toBe(0)
    expect(decoded.frames).toHaveLength(2)
    expect(decoded.frames[0].id).toBe(42)
    expect(parseJsonRpcMessage(decoded.frames[0].payload)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'ping'
    })
    expect(() => parseJsonRpcMessage(Buffer.from('{"jsonrpc":"1.0","id":1}', 'utf8'))).toThrow(
      /Invalid JSON-RPC version: 1\.0/
    )
  })

  it('evaluates managed serving gate, setup failure cause chain, host server status, and runtime recovery errors', () => {
    expect(
      unservedManagedResult('env-1', {
        state: 'unverifiable',
        detail: MANAGED_TAVROD_NOT_ACTIVATED_DETAIL
      })
    ).toBeNull()

    const fenced = unservedManagedResult('env-1', {
      state: 'unverifiable',
      detail: MANAGED_TAVROD_FENCED_DETAIL
    })
    expect(fenced).toEqual({
      route: 'managed',
      environmentId: 'env-1',
      serving: { state: 'unverifiable', detail: MANAGED_TAVROD_FENCED_DETAIL },
      fenceHeld: true
    })

    const afterUpdate = managedResultAfterUpdate(
      'env-1',
      { state: 'unverifiable', detail: MANAGED_TAVROD_NOT_ACTIVATED_DETAIL },
      {
        note: { state: 'deferred', detail: 'busy' },
        reason: 'update_deferred',
        fenceBusy: true,
        recorded: false
      }
    )
    expect(afterUpdate.fenceHeld).toBe(true)
    expect(afterUpdate.update).toEqual({ state: 'deferred', detail: 'busy' })
    expect(afterUpdate.serving).toBeDefined()

    const innerNodeErr = Object.assign(new Error('offline'), {
      name: 'NodeRuntimeUnreachableError',
      mirror: 'unset'
    })
    const wrappedErr = new Error('install aborted', {
      cause: Object.assign(sftpSessionClosedError(), { cause: innerNodeErr })
    })
    expect(setupFailure(wrappedErr)).toEqual({
      detail: 'install aborted',
      contactLost: true,
      nodeDownloadBlocked: { mirror: 'unset' }
    })

    const huge = 'a'.repeat(16_050)
    const bounded = boundedDetail(huge)
    expect(bounded.startsWith('…')).toBe(true)
    expect(bounded.length).toBe(16_001)

    expect(isSshHostServed({ kind: 'managed', environmentId: 'env-1' })).toBe(true)
    expect(isSshHostServed({ kind: 'relay', reason: 'relay_terminals_live', bridged: true })).toBe(
      true
    )
    expect(
      isSshHostKeptForBridgedTerminals({
        kind: 'relay',
        reason: 'relay_terminals_live',
        bridged: true
      })
    ).toBe(true)
    expect(isSshHostServed({ kind: 'relay', reason: 'failed' })).toBe(false)

    expect(classifyRemoteRuntimeErrorViaRust('runtime_rpc_queue_overloaded', 'full')).toEqual({
      isRecoverable: true,
      isQueueOverload: true,
      suggestedAction: 'retry_after_drain'
    })
    expect(
      classifyRemoteRuntimeErrorViaRust(undefined, 'Remote terminal stream is not connected')
    ).toEqual({
      isRecoverable: true,
      isQueueOverload: false,
      suggestedAction: 'retry_backoff'
    })
    expect(classifyRemoteRuntimeErrorViaRust('auth_failed', 'denied')).toEqual({
      isRecoverable: false,
      isQueueOverload: false,
      suggestedAction: 'fatal'
    })
  })

  it('supports persistent NDJSON sessions over a single remote-ssh-bridge process', () => {
    const bin = resolveBuiltRustBinary()
    const requests = [
      { op: 'transfer_budget_session_create', sessionId: 'sess-1' },
      { op: 'transfer_budget_session_record', sessionId: 'sess-1', paths: ['/a', '/b'], depth: 2 },
      { op: 'transfer_budget_session_release', sessionId: 'sess-1', bytes: 264, entries: 1 },
      { op: 'transfer_budget_session_close', sessionId: 'sess-1' }
    ]
    const result = runProcessSync({
      program: bin,
      args: ['remote-ssh-bridge'],
      input: `${requests.map((r) => JSON.stringify(r)).join('\n')}\n`,
      timeoutMs: 10_000
    })
    expect(result.code).toBe(0)
    const lines = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines).toHaveLength(4)
    expect(lines[1].result.ok).toBe(true)
    expect(lines[2].state).toEqual({ retainedBytes: 0, entries: 0 })
    expect(lines[3].removed).toBe(true)
  })

  it('explicitly throws RustRemoteBridgeError when tavro-rust binary is missing (no silent fallback)', async () => {
    const missingBin = '/nonexistent/path/to/tavro-rust-missing-94'
    const target: SshTarget = {
      id: 't-missing',
      label: 'missing',
      source: 'manual',
      host: '10.0.0.1',
      port: 22,
      username: 'root'
    }

    expect(() => buildPlainSshTerminalArgsViaRust(target, undefined, missingBin)).toThrow(
      RustRemoteBridgeError
    )
    expect(() =>
      transferBudgetRecordViaRust({ retainedBytes: 0, entries: 0 }, ['/a'], 1, missingBin)
    ).toThrow(RustRemoteBridgeError)
    expect(() => classifySetupFailureViaRust([], 'err', missingBin)).toThrow(RustRemoteBridgeError)

    await expect(buildPosixBrowseCommandViaRust('/tmp', missingBin)).rejects.toThrow(
      RustRemoteBridgeError
    )
    await expect(
      validateSftpNamespaceMappingViaRust(
        '/home/a/.tavro/f',
        {
          homeRelativeNamespaceRoot: '.tavro',
          homeRelativePath: '.tavro/f',
          shellProbePath: '/home/a/.tavro/.m',
          homeRelativeProbePath: '.tavro/.m'
        },
        missingBin
      )
    ).rejects.toThrow(RustRemoteBridgeError)
  })
})
