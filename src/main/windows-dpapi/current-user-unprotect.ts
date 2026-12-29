import { runProcess } from '@tavro/process-host'
import { windowsPowerShellPath } from '@tavro/process-host/windows-system-binary'
import { loadRustInprocessModule } from '../rust-runtime/rust-inprocess-module'
import { rustClassifyDpapiUnprotectResult } from '../windows/rust-windows-metadata-client'

const UNPROTECT_SCRIPT = [
  'try { Add-Type -AssemblyName System.Security.Cryptography.ProtectedData -ErrorAction Stop }',
  'catch { try { Add-Type -AssemblyName System.Security -ErrorAction Stop } catch {} };',
  '$in=[Convert]::FromBase64String([Console]::In.ReadLine());',
  '$out=[System.Security.Cryptography.ProtectedData]::Unprotect($in,$null,',
  '[System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
  '[Convert]::ToBase64String($out)'
].join('')

/**
 * Decrypts a current-user DPAPI blob (no entropy) given as single-line base64. Resolves null when
 * DPAPI refuses it; rejects when PowerShell could not start or finish, so callers can retry.
 */
export async function unprotectWindowsDpapiCurrentUser(blobBase64: string): Promise<Buffer | null> {
  // Ciphertext and plaintext travel over stdin/stdout, never argv; the system path avoids Electron's PATH.
  const result = await runProcess({
    program: windowsPowerShellPath(),
    args: ['-NoProfile', '-NonInteractive', '-Command', UNPROTECT_SCRIPT],
    timeoutMs: 10_000,
    input: blobBase64
  })
  await loadRustInprocessModule()
  const classified = rustClassifyDpapiUnprotectResult({
    exitCode: result.code,
    timedOut: result.timedOut,
    stderr: result.stderr,
    stdout: result.stdout
  })
  if (classified.status === 'error') {
    throw new Error(`PowerShell DPAPI decryption did not finish (${classified.errorKind})`)
  }
  return classified.status === 'ok' && classified.plaintextBase64
    ? Buffer.from(classified.plaintextBase64, 'base64')
    : null
}

/** Shares one PowerShell run per distinct latest blob; a run that never finished is dropped so the next call retries. */
export function createLatestBlobDpapiUnprotect(): (blobBase64: string) => Promise<Buffer | null> {
  let latest: { blobBase64: string; result: Promise<Buffer | null> } | null = null
  return (blobBase64) => {
    if (latest?.blobBase64 !== blobBase64) {
      const entry = { blobBase64, result: unprotectWindowsDpapiCurrentUser(blobBase64) }
      void entry.result.catch(() => {
        if (latest === entry) {
          latest = null
        }
      })
      latest = entry
    }
    return latest.result
  }
}
