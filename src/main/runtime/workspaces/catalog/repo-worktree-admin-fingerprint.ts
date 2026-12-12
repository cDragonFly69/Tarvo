import { readRepoWorktreeAdminFingerprintViaRust } from '../../../workspaces/catalog/rust-workspace-catalog-client'

/** Fingerprint local Git admin state without a subprocess; null requires a real scan.
 * Sparse patterns and opaque packed/reftable tips need periodic unconditional rescans beyond coarse file stamps. */
export async function readRepoWorktreeAdminFingerprint(repoPath: string): Promise<string | null> {
  return readRepoWorktreeAdminFingerprintViaRust(repoPath)
}
