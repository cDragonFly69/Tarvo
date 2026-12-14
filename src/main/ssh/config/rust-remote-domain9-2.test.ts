import { createHash, createHmac } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RustRemoteBridgeError } from './rust-remote-ssh-bridge'
import {
  decideHostKeyViaRust,
  encodePosixPrintfRecordsViaRust,
  expandIdentityFileTokensViaRust,
  expandSshConfigIncludesViaRust,
  hostKeyFingerprintOfViaRust,
  matchKnownHostsViaRust,
  orderServerHostKeyAlgorithmsViaRust,
  parseKnownHostsViaRust,
  wrapRemoteCommandForPosixShellViaRust
} from './rust-remote-ssh-protocol-bridge'
import { expandIdentityFileTokens } from './ssh-identity-file-tokens'
import { hostKeyFingerprintOf } from '../host-keys/ssh-host-key-verifier'
import { parseKnownHosts, matchKnownHosts } from '../host-keys/ssh-known-hosts'
import { decideHostKey } from '../host-keys/ssh-host-key-decision'

const ED_A = 'AAAAC3NzaC1lZDI1NTE5AAAAIKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq'
const ED_B = 'AAAAC3NzaC1lZDI1NTE5AAAAILu7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7'
const RSA_A =
  'AAAAB3NzaC1yc2EAAABAzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzA=='

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('9.2 tavro-remote SSH protocol real-binary E2E', () => {
  it('expands SSH config Includes in lexical order with cycle detection and depth cap', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavro-92-inc-'))
    tempDirs.push(dir)
    mkdirSync(join(dir, 'conf.d'), { recursive: true })
    writeFileSync(
      join(dir, 'config'),
      'Include conf.d/*.conf\nInclude a.conf\nInclude ${EXTRA_INC}\n',
      'utf8'
    )
    writeFileSync(join(dir, 'conf.d', '20-z.conf'), 'Host z\n', 'utf8')
    writeFileSync(join(dir, 'conf.d', '10-a.conf'), 'Host a\n', 'utf8')
    writeFileSync(join(dir, 'a.conf'), 'Include b.conf\nHost from-a\n', 'utf8')
    writeFileSync(join(dir, 'b.conf'), 'Include a.conf\nHost from-b\n', 'utf8')
    writeFileSync(join(dir, 'env.conf'), 'Host from-env\n', 'utf8')

    const result = expandSshConfigIncludesViaRust({
      configPath: join(dir, 'config'),
      home: dir,
      username: 'dev',
      uid: '1001',
      hostname: 'box.example.com',
      shortHostname: 'box',
      env: { EXTRA_INC: 'env.conf' }
    })

    const hosts = result.text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('Host '))
    expect(hosts).toEqual(['Host a', 'Host z', 'Host from-b', 'Host from-a', 'Host from-env'])
  })

  it('expands IdentityFile %x and ${ENV} tokens in a single pass without re-scanning', () => {
    const prev = process.env.TAVRO_92_KEY_DIR
    process.env.TAVRO_92_KEY_DIR = '/vault/%u'
    try {
      const resolved = new Map<string, string>([
        ['hostname', '10.1.2.3'],
        ['host', 'prod'],
        ['port', '2222'],
        ['user', 'deploy']
      ])
      expect(expandIdentityFileTokens('${TAVRO_92_KEY_DIR}/%h-%n-%p-%r/%%', resolved)).toBe(
        '/vault/%u/10.1.2.3-prod-2222-deploy/%'
      )
      expect(expandIdentityFileTokens('${UNSET_92_VAR}/id_ed25519', resolved)).toBe(
        '${UNSET_92_VAR}/id_ed25519'
      )
      expect(expandIdentityFileTokens('%d/%C/id_ed25519', resolved)).toBe('%d/%C/id_ed25519')
    } finally {
      if (prev === undefined) {
        delete process.env.TAVRO_92_KEY_DIR
      } else {
        process.env.TAVRO_92_KEY_DIR = prev
      }
    }
  })

  it('matches hashed/wildcard/revoked known_hosts, computes SHA256 fingerprint, and decides trust', () => {
    const salt = Buffer.alloc(20, 7)
    const hash = createHmac('sha1', salt).update('[hashed.example]:2222').digest()
    const hashedHost = `|1|${salt.toString('base64')}|${hash.toString('base64')}`

    const entries = parseKnownHosts(
      [
        `${hashedHost} ssh-ed25519 ${ED_A}`,
        `@revoked revoked.example ssh-ed25519 ${ED_A}`,
        `*.wild.example,!deny.wild.example ssh-ed25519 ${ED_B}`,
        `rsa.example ssh-rsa ${RSA_A}`
      ].join('\n')
    )

    const keyA = Buffer.from(ED_A, 'base64')
    const keyB = Buffer.from(ED_B, 'base64')
    const expectedFp = `SHA256:${createHash('sha256').update(keyA).digest('base64').replace(/=+$/, '')}`
    expect(hostKeyFingerprintOf(keyA)).toBe(expectedFp)

    expect(
      matchKnownHosts(entries, {
        host: 'hashed.example',
        port: 2222,
        keyType: 'ssh-ed25519',
        key: keyA
      })
    ).toBe('match')

    expect(
      matchKnownHosts(entries, {
        host: 'revoked.example',
        port: 22,
        keyType: 'ssh-ed25519',
        key: keyA
      })
    ).toBe('revoked')

    expect(
      matchKnownHosts(entries, {
        host: 'deny.wild.example',
        port: 22,
        keyType: 'ssh-ed25519',
        key: keyB
      })
    ).toBe('unknown')

    const decision = decideHostKey({
      knownHostsOutcome: 'mismatch',
      storeOutcome: 'unknown',
      strictHostKeyChecking: 'ask',
      policy: { kind: 'standard' },
      siteConfigSuppressed: false,
      knownHostsUnreadable: false,
      displayHost: 'hashed.example',
      port: 2222
    })
    expect(decision.action).toBe('reject')
    expect(decision.disagreeingSource).toBe('known-hosts')
    expect(decision.reason).toContain("ssh-keygen -R '[hashed.example]:2222'")
  })

  it.skipIf(process.platform === 'win32')(
    'wraps and compresses POSIX commands via Rust and executes cleanly in /bin/sh',
    () => {
      const payload = 'hello-92-☃-!\\$\n'.repeat(800)
      const command = `printf '%s' '${payload.replace(/'/g, "'\\''")}'`
      const wrapped = wrapRemoteCommandForPosixShellViaRust(command, true)
      expect(wrapped).toContain('gzip -dc')
      expect(Buffer.byteLength(wrapped)).toBeLessThan(Buffer.byteLength(command))

      const res = spawnSync('/bin/sh', ['-c', wrapped], { encoding: 'utf8' })
      expect(res.status).toBe(0)
      expect(res.stdout).toBe(payload)
    }
  )

  it('throws explicit RustRemoteBridgeError when tavro-rust binary is missing (no silent fallback)', () => {
    const missing = '/nonexistent/path/to/tavro-rust-missing'

    expect(() =>
      expandSshConfigIncludesViaRust(
        {
          configPath: '/tmp/config',
          home: '/tmp',
          username: 'dev',
          hostname: 'box',
          shortHostname: 'box',
          env: {}
        },
        missing
      )
    ).toThrow(RustRemoteBridgeError)

    expect(() =>
      expandIdentityFileTokensViaRust('%d/id_ed25519', { home: '/tmp', env: {} }, missing)
    ).toThrow(RustRemoteBridgeError)

    expect(() => parseKnownHostsViaRust(`example.com ssh-ed25519 ${ED_A}`, missing)).toThrow(
      RustRemoteBridgeError
    )
    expect(() => hostKeyFingerprintOfViaRust(Buffer.from(ED_A, 'base64'), missing)).toThrow(
      RustRemoteBridgeError
    )
    expect(() =>
      matchKnownHostsViaRust(
        [],
        { host: 'example.com', port: 22, keyType: 'ssh-ed25519', keyBase64: ED_A },
        missing
      )
    ).toThrow(RustRemoteBridgeError)
    expect(() =>
      orderServerHostKeyAlgorithmsViaRust(
        [],
        'example.com',
        22,
        ['ssh-ed25519'],
        [],
        false,
        missing
      )
    ).toThrow(RustRemoteBridgeError)
    expect(() =>
      decideHostKeyViaRust(
        {
          knownHostsOutcome: 'unknown',
          storeOutcome: 'unknown',
          strictHostKeyChecking: 'ask',
          policy: { kind: 'standard' },
          siteConfigSuppressed: false,
          knownHostsUnreadable: false,
          displayHost: 'example.com',
          port: 22
        },
        missing
      )
    ).toThrow(RustRemoteBridgeError)
    expect(() => encodePosixPrintfRecordsViaRust('echo hi', missing)).toThrow(RustRemoteBridgeError)
    expect(() => wrapRemoteCommandForPosixShellViaRust('echo hi', true, missing)).toThrow(
      RustRemoteBridgeError
    )
  })
})
