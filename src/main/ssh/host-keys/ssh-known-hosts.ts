/** Match OpenSSH10.2p1's measured trust behavior, especially ordered lookup passes and global revocation precedence. */
import {
  formatHostKeyFingerprintViaRust,
  matchKnownHostsViaRust,
  parseKnownHostsLineViaRust,
  parseKnownHostsViaRust,
  readHostKeyTypeViaRust,
  type RustKnownHostsEntry
} from '../config/rust-remote-ssh-protocol-bridge'

/** Ordered by severity: the first one that applies decides. */
export type KnownHostsOutcome =
  | 'match'
  | 'mismatch'
  | 'revoked'
  | 'ca-only'
  | 'unknown-type-known-host'
  | 'unknown'

export type KnownHostsEntry = {
  /** `@revoked` / `@cert-authority`; a line with any other marker is dropped at parse time. */
  marker?: 'revoked' | 'cert-authority'
  /** Literal or glob host patterns, lower-cased. Empty when the line is hashed. */
  patterns: string[]
  /** Present only for `|1|salt|hash` lines. */
  hashed?: { salt: Buffer; hash: Buffer }
  /** Whether any pattern on the line is a `!negation`. One negated match vetoes the whole line. */
  negations: string[]
  keyType: string
  key: Buffer
}

export function toRustKnownHostsEntry(entry: KnownHostsEntry): RustKnownHostsEntry {
  return {
    ...(entry.marker ? { marker: entry.marker } : {}),
    patterns: entry.patterns,
    ...(entry.hashed
      ? {
          hashed: {
            saltBase64: entry.hashed.salt.toString('base64'),
            hashBase64: entry.hashed.hash.toString('base64')
          }
        }
      : {}),
    negations: entry.negations,
    keyType: entry.keyType,
    keyBase64: entry.key.toString('base64')
  }
}

function fromRustKnownHostsEntry(entry: RustKnownHostsEntry): KnownHostsEntry {
  return {
    ...(entry.marker ? { marker: entry.marker } : {}),
    patterns: entry.patterns,
    ...(entry.hashed
      ? {
          hashed: {
            salt: Buffer.from(entry.hashed.saltBase64, 'base64'),
            hash: Buffer.from(entry.hashed.hashBase64, 'base64')
          }
        }
      : {}),
    negations: entry.negations,
    keyType: entry.keyType,
    key: Buffer.from(entry.keyBase64, 'base64')
  }
}

/** Read the blob's algorithm so mismatched declared line types cannot grant trust. */
export function readHostKeyType(key: Buffer): string | undefined {
  return readHostKeyTypeViaRust(key)
}

/** `SHA256:...` exactly as `ssh-keygen -lf` prints it, base64 with padding stripped. */
export function formatHostKeyFingerprint(sha256Base64: string): string {
  return formatHostKeyFingerprintViaRust(sha256Base64)
}

/** Returns undefined for blank lines, comments, and anything malformed — never throws. */
export function parseKnownHostsLine(line: string): KnownHostsEntry | undefined {
  const parsed = parseKnownHostsLineViaRust(line)
  return parsed ? fromRustKnownHostsEntry(parsed) : undefined
}

export function parseKnownHosts(contents: string): KnownHostsEntry[] {
  return parseKnownHostsViaRust(contents).map(fromRustKnownHostsEntry)
}

/** Try port-qualified then bare host; any plain first-pass entry decides. HostKeyAlias skips port qualification entirely, as measured against OpenSSH10.2p1. */
export function hostCandidatePasses(
  host: string,
  port: number,
  isHostKeyAlias = false
): string[][] {
  const lower = host.toLowerCase()
  return port === 22 || isHostKeyAlias ? [[lower]] : [[`[${lower}]:${port}`], [lower]]
}

export type KnownHostsQuery = {
  host: string
  port: number
  keyType: string
  key: Buffer
  /** True when `host` came from `HostKeyAlias`, which ssh looks up without the port. */
  isHostKeyAlias?: boolean
}

/** Union caller-supplied files: an exact key hit wins over disagreeing entries elsewhere. */
export function matchKnownHosts(
  entries: readonly KnownHostsEntry[],
  query: KnownHostsQuery
): KnownHostsOutcome {
  return matchKnownHostsViaRust(entries.map(toRustKnownHostsEntry), {
    host: query.host,
    port: query.port,
    keyType: query.keyType,
    keyBase64: query.key.toString('base64'),
    isHostKeyAlias: query.isHostKeyAlias
  })
}
