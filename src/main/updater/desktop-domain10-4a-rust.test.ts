import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { afterAll, describe, expect, it } from 'vitest'
import {
  invokeUpdaterVerify,
  resolveUpdaterVerifyRustExecutable,
  rustEvaluateInstallPreflight,
  rustIsInUpdaterPendingCache,
  rustValidateLinuxPackageArtifact,
  rustVerifyDownloadedArtifact,
  UpdaterVerifyRustUnavailableError
} from './rust-updater-verify-client'
import type { RustInstallPreflightInput } from './updater-verify-contract'
import {
  clearDownloadedArtifactVerifications,
  verifyDownloadedUpdateArtifact,
  verifyDownloadedUpdateEvent
} from './lifecycle/updater-download-verify'
import {
  describeInstallPreflightBlock,
  evaluateHostInstallPreflight,
  evaluateNonMacInstallPreflight,
  resolveHostInstallTargetPath
} from './lifecycle/updater-install-preflight'

const MISSING_BINARY = '/nonexistent/tavro-rust-domain10-4a-missing-binary'
const tempDirs: string[] = []

afterAll(() => {
  clearDownloadedArtifactVerifications()
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tavro-domain10-4a-'))
  tempDirs.push(dir)
  return dir
}

function sha512Base64(payload: Buffer | string): string {
  return createHash('sha512').update(payload).digest('base64')
}

function preflightBase(overrides: Partial<RustInstallPreflightInput>): RustInstallPreflightInput {
  return {
    platform: 'darwin',
    installPath: '/Applications/Tavro.app/Contents/MacOS/Tavro',
    pathWritable: true,
    ...overrides
  }
}

describe('domain 10.4a updater verification (real tavro-rust binary)', () => {
  it('registers desktop.updater-verify alongside all existing desktop.* capabilities', () => {
    const binary = resolveUpdaterVerifyRustExecutable()
    const res = runProcessSync({
      program: binary,
      args: ['capabilities'],
      timeoutMs: 5_000,
      maxOutputBytes: 1024 * 1024
    })
    expect(res.code).toBe(0)
    const parsed = JSON.parse(res.stdout) as { implemented: string[] }
    expect(parsed.implemented).toEqual(
      expect.arrayContaining([
        'desktop.window-bounds',
        'desktop.updater-policy',
        'desktop.updater-manifest',
        'desktop.menu-rules',
        'desktop.tray-state',
        'desktop.notification-policy',
        'desktop.windows-metadata',
        'desktop.dpapi-metadata',
        'desktop.updater-verify'
      ])
    )
  })

  it('verifies downloaded artifacts through manifest SHA-512 and rejects tampering, drift, and unsafe paths', async () => {
    const root = tempDir()
    const cacheRoot = join(root, 'cache')
    const pendingDir = join(cacheRoot, 'tavro-updater', 'pending')
    mkdirSync(pendingDir, { recursive: true })
    const payload = Buffer.from('tavro-desktop-installer-payload-v2')
    const digest = sha512Base64(payload)
    const filePath = join(pendingDir, 'Tavro Setup 1.4.273.deb')
    writeFileSync(filePath, payload)
    const manifest = `version: 1.4.273\nfiles:\n  - url: Tavro%20Setup%201.4.273.deb\n    sha512: ${digest}\n    size: ${payload.length}\n`

    const verified = await rustVerifyDownloadedArtifact({
      downloadedFile: filePath,
      version: '1.4.273',
      manifestText: manifest,
      cacheRoot,
      requirePendingCache: true
    })
    expect(verified).toMatchObject({
      verified: true,
      expectedSha512: digest,
      actualSha512: digest,
      fileSize: payload.length,
      manifestVersion: '1.4.273'
    })

    const tampered = Buffer.from(payload)
    tampered[0] ^= 0xff
    writeFileSync(filePath, tampered)
    const rejected = await rustVerifyDownloadedArtifact({
      downloadedFile: filePath,
      version: '1.4.273',
      manifestText: manifest,
      cacheRoot,
      requirePendingCache: true
    })
    expect(rejected).toMatchObject({
      verified: false,
      failureKind: 'digest-mismatch',
      recoveryAction: 'redownload'
    })
    expect(rejected.actualSha512).not.toBe(digest)

    writeFileSync(filePath, payload)
    expect(
      await rustVerifyDownloadedArtifact({
        downloadedFile: filePath,
        version: '1.4.999',
        manifestText: manifest
      })
    ).toMatchObject({ verified: false, failureKind: 'manifest-version-mismatch' })

    expect(
      await rustVerifyDownloadedArtifact({
        downloadedFile: filePath,
        version: '1.4.273',
        manifestText: manifest,
        expectedSha512: sha512Base64('different-release-bytes')
      })
    ).toMatchObject({ verified: false, failureKind: 'digest-conflict' })

    expect(
      await rustVerifyDownloadedArtifact({
        downloadedFile: filePath,
        version: '1.4.273',
        manifestText: manifest,
        maxFileSizeBytes: payload.length - 1
      })
    ).toMatchObject({ verified: false, failureKind: 'too-large' })

    expect(
      await rustVerifyDownloadedArtifact({
        downloadedFile: `${pendingDir}/../pending/Tavro Setup 1.4.273.deb`,
        expectedSha512: digest
      })
    ).toMatchObject({
      verified: false,
      failureKind: 'path-traversal',
      recoveryAction: 'discard-artifact'
    })

    const outsideDir = join(root, 'outside')
    mkdirSync(outsideDir)
    const outsideFile = join(outsideDir, 'Tavro Setup 1.4.273.deb')
    writeFileSync(outsideFile, payload)
    expect(
      await rustVerifyDownloadedArtifact({
        downloadedFile: outsideFile,
        expectedSha512: digest,
        cacheRoot,
        requirePendingCache: true
      })
    ).toMatchObject({
      verified: false,
      failureKind: 'outside-cache-root',
      recoveryAction: 'discard-artifact'
    })

    expect(
      await rustVerifyDownloadedArtifact({
        downloadedFile: join(pendingDir, 'missing.deb'),
        expectedSha512: digest,
        cacheRoot,
        requirePendingCache: true
      })
    ).toMatchObject({ verified: false, failureKind: 'missing' })

    if (process.platform !== 'win32') {
      const linkPath = join(pendingDir, 'Tavro Setup 1.4.273.link.deb')
      symlinkSync(filePath, linkPath)
      expect(
        await rustVerifyDownloadedArtifact({
          downloadedFile: linkPath,
          expectedSha512: digest,
          cacheRoot,
          requirePendingCache: true
        })
      ).toMatchObject({
        verified: false,
        failureKind: 'symlink-escape',
        recoveryAction: 'discard-artifact'
      })
    }
  })

  it('validates Linux package recovery paths and digests through Rust', async () => {
    const root = tempDir()
    const cacheRoot = join(root, 'cache')
    const updaterDir = join(cacheRoot, 'tavro-updater')
    const pendingDir = join(updaterDir, 'pending')
    mkdirSync(pendingDir, { recursive: true })
    const payload = Buffer.from('tavro-linux-package-bytes')
    const digest = sha512Base64(payload)
    const packagePath = join(pendingDir, 'tavro.deb')
    writeFileSync(packagePath, payload)

    expect(
      await rustValidateLinuxPackageArtifact({
        path: packagePath,
        expectedSha512: digest,
        cacheRoot
      })
    ).toEqual({ ok: true })
    expect(await rustIsInUpdaterPendingCache(cacheRoot, packagePath)).toBe(true)

    writeFileSync(packagePath, 'tampered-package')
    expect(
      await rustValidateLinuxPackageArtifact({
        path: packagePath,
        expectedSha512: digest,
        cacheRoot
      })
    ).toEqual({ ok: false, reason: 'hash-mismatch' })
    writeFileSync(packagePath, payload)

    const deepPending = join(cacheRoot, 'evil', 'nested', 'pending')
    mkdirSync(deepPending, { recursive: true })
    const deepPath = join(deepPending, 'tavro.deb')
    writeFileSync(deepPath, payload)
    expect(
      await rustValidateLinuxPackageArtifact({
        path: deepPath,
        expectedSha512: digest,
        cacheRoot
      })
    ).toEqual({ ok: false, reason: 'not-regular' })

    expect(
      await rustValidateLinuxPackageArtifact({
        path: join(pendingDir, 'gone.deb'),
        expectedSha512: digest,
        cacheRoot
      })
    ).toEqual({ ok: false, reason: 'missing' })

    if (process.platform !== 'win32') {
      const linkDir = join(cacheRoot, 'link-to-updater')
      symlinkSync(updaterDir, linkDir)
      expect(
        await rustIsInUpdaterPendingCache(cacheRoot, join(linkDir, 'pending', 'tavro.deb'))
      ).toBe(true)
      const symlinkPackage = join(pendingDir, 'link.deb')
      symlinkSync(packagePath, symlinkPackage)
      expect(
        await rustValidateLinuxPackageArtifact({
          path: symlinkPackage,
          expectedSha512: digest,
          cacheRoot
        })
      ).toEqual({ ok: false, reason: 'not-regular' })
    }
  })

  it('evaluates macOS, Windows, and Linux install preflight boundaries', async () => {
    expect(await rustEvaluateInstallPreflight(preflightBase({}))).toMatchObject({
      decision: 'proceed',
      reason: 'ok',
      recoveryAction: 'none',
      allowed: true
    })
    expect(
      await rustEvaluateInstallPreflight(preflightBase({ appTranslocated: true }))
    ).toMatchObject({
      decision: 'block',
      reason: 'app-translocated',
      recoveryAction: 'move-app-to-applications',
      allowed: false
    })
    expect(
      await rustEvaluateInstallPreflight(
        preflightBase({
          installPath: '/Volumes/A/AppTranslocation/123/Tavro.app/Contents/MacOS/Tavro'
        })
      )
    ).toMatchObject({ reason: 'app-translocated' })
    expect(
      await rustEvaluateInstallPreflight(preflightBase({ readOnlyVolume: true }))
    ).toMatchObject({
      reason: 'read-only-volume',
      recoveryAction: 'choose-writable-volume'
    })
    expect(
      await rustEvaluateInstallPreflight(preflightBase({ pathWritable: false }))
    ).toMatchObject({
      reason: 'install-path-not-writable',
      recoveryAction: 'grant-permissions'
    })
    expect(
      await rustEvaluateInstallPreflight(preflightBase({ blockingInstanceCount: 2 }))
    ).toMatchObject({
      reason: 'running-instances',
      recoveryAction: 'close-running-instances'
    })
    expect(
      await rustEvaluateInstallPreflight(preflightBase({ installerReady: false }))
    ).toMatchObject({
      decision: 'wait',
      reason: 'installer-not-ready',
      recoveryAction: 'wait-for-staging',
      allowed: false
    })

    const windowsBase = preflightBase({
      platform: 'win32',
      installPath: 'C:\\Program Files\\Tavro\\Tavro.exe',
      installDirectoryStatus: 'dedicated'
    })
    expect(await rustEvaluateInstallPreflight(windowsBase)).toMatchObject({
      decision: 'proceed',
      allowed: true
    })
    expect(
      await rustEvaluateInstallPreflight({
        ...windowsBase,
        installDirectoryStatus: 'not-dedicated'
      })
    ).toMatchObject({
      decision: 'proceed',
      allowed: true,
      recoveryAction: 'use-default-install-directory',
      warnings: ['install_directory_not_dedicated']
    })
    expect(
      await rustEvaluateInstallPreflight({
        ...windowsBase,
        installDirectoryStatus: 'contains-whitespace'
      })
    ).toMatchObject({
      allowed: true,
      recoveryAction: 'use-default-install-directory',
      warnings: ['install_directory_contains_whitespace']
    })
    expect(
      await rustEvaluateInstallPreflight({
        ...windowsBase,
        requiresElevation: true,
        hasElevation: false
      })
    ).toMatchObject({
      decision: 'block',
      reason: 'insufficient-permissions',
      recoveryAction: 'relaunch-elevated'
    })
    expect(
      await rustEvaluateInstallPreflight({
        ...windowsBase,
        artifactVerified: false,
        artifactFailureKind: 'digest-mismatch'
      })
    ).toMatchObject({
      decision: 'block',
      reason: 'artifact-not-verified',
      recoveryAction: 'redownload'
    })
    expect(
      await rustEvaluateInstallPreflight({
        ...windowsBase,
        artifactVerified: false,
        artifactFailureKind: 'symlink-escape'
      })
    ).toMatchObject({
      decision: 'block',
      reason: 'artifact-corrupt',
      recoveryAction: 'discard-artifact'
    })

    const linuxBase = preflightBase({
      platform: 'linux',
      installPath: '/home/user/.local/bin/tavro',
      packageType: 'appimage'
    })
    expect(await rustEvaluateInstallPreflight(linuxBase)).toMatchObject({
      decision: 'proceed',
      allowed: true
    })
    expect(await rustEvaluateInstallPreflight({ ...linuxBase, packageType: 'deb' })).toMatchObject({
      decision: 'manual-install',
      reason: 'manual-install-required',
      recoveryAction: 'use-package-manager',
      requiresManualInstall: true,
      allowed: false
    })
    expect(
      await rustEvaluateInstallPreflight({ ...linuxBase, packageType: 'unusable' })
    ).toMatchObject({
      decision: 'block',
      reason: 'package-marker-unusable',
      recoveryAction: 'repair-install'
    })
    expect(
      await rustEvaluateInstallPreflight({ ...linuxBase, externallyManaged: true })
    ).toMatchObject({
      reason: 'externally-managed',
      recoveryAction: 'use-package-manager'
    })
    expect(
      await rustEvaluateInstallPreflight({ ...linuxBase, readOnlyVolume: true })
    ).toMatchObject({
      reason: 'read-only-volume'
    })
    expect(await rustEvaluateInstallPreflight({ ...linuxBase, pathWritable: false })).toMatchObject(
      {
        reason: 'install-path-not-writable'
      }
    )
  })

  it('verifies download events through the host helper and fails explicitly when tavro-rust is missing', async () => {
    const root = tempDir()
    const payload = Buffer.from('tavro-download-event-payload')
    const digest = sha512Base64(payload)
    const filePath = join(root, 'Tavro-1.4.273.AppImage')
    writeFileSync(filePath, payload)
    expect(
      await verifyDownloadedUpdateArtifact({
        version: '1.4.273',
        downloadedFile: filePath,
        files: [{ url: 'Tavro-1.4.273.AppImage', sha512: digest, size: payload.length }],
        sha512: digest
      })
    ).toMatchObject({ status: 'verified', expectedSha512: digest, actualSha512: digest })

    writeFileSync(filePath, 'tampered-download-event')
    expect(
      await verifyDownloadedUpdateArtifact({
        version: '1.4.273',
        downloadedFile: filePath,
        files: [{ url: 'Tavro-1.4.273.AppImage', sha512: digest }]
      })
    ).toMatchObject({ status: 'failed', failureKind: 'digest-mismatch' })
    clearDownloadedArtifactVerifications()
    expect(await verifyDownloadedUpdateArtifact({ version: '1.4.273' })).toEqual({
      status: 'skipped'
    })

    await expect(
      rustVerifyDownloadedArtifact({ downloadedFile: filePath }, MISSING_BINARY)
    ).rejects.toThrow(UpdaterVerifyRustUnavailableError)
    await expect(
      rustValidateLinuxPackageArtifact(
        { path: filePath, expectedSha512: digest, cacheRoot: root },
        MISSING_BINARY
      )
    ).rejects.toThrow(UpdaterVerifyRustUnavailableError)
    await expect(rustIsInUpdaterPendingCache(root, filePath, MISSING_BINARY)).rejects.toThrow(
      UpdaterVerifyRustUnavailableError
    )
    await expect(rustEvaluateInstallPreflight(preflightBase({}), MISSING_BINARY)).rejects.toThrow(
      UpdaterVerifyRustUnavailableError
    )
    await expect(
      verifyDownloadedUpdateArtifact(
        { version: '1.4.273', downloadedFile: filePath },
        MISSING_BINARY
      )
    ).rejects.toThrow(UpdaterVerifyRustUnavailableError)
  })

  it('propagates missing-binary, nonzero-exit, and invalid-JSON failures explicitly from host entry points', async () => {
    const root = tempDir()
    const filePath = join(root, 'Tavro-1.4.273.AppImage')
    const payload = Buffer.from('tavro-host-entry-payload')
    const digest = sha512Base64(payload)
    writeFileSync(filePath, payload)

    const previous = process.env.TAVRO_RUST_RUNTIME_PATH
    process.env.TAVRO_RUST_RUNTIME_PATH = MISSING_BINARY
    try {
      await expect(
        evaluateHostInstallPreflight({
          platform: 'darwin',
          installPath: '/Applications/Tavro.app/Contents/MacOS/Tavro',
          version: '1.4.273',
          pathWritable: true,
          artifactVerified: true
        })
      ).rejects.toThrow(UpdaterVerifyRustUnavailableError)
      const event = await verifyDownloadedUpdateEvent({
        version: '1.4.273',
        downloadedFile: filePath,
        files: [{ url: 'Tavro-1.4.273.AppImage', sha512: digest }]
      })
      expect(event).toMatchObject({ ok: false, reason: 'rust-unavailable' })
      if (!event.ok) {
        expect(event.status).toMatchObject({
          state: 'error',
          failurePhase: 'download',
          version: '1.4.273',
          retryable: true
        })
      }
    } finally {
      if (previous === undefined) {
        delete process.env.TAVRO_RUST_RUNTIME_PATH
      } else {
        process.env.TAVRO_RUST_RUNTIME_PATH = previous
      }
    }

    if (process.platform !== 'win32') {
      const failingScript = join(root, 'fail.sh')
      writeFileSync(failingScript, '#!/bin/sh\necho "boom" >&2\nexit 3\n')
      chmodSync(failingScript, 0o755)
      await expect(rustEvaluateInstallPreflight(preflightBase({}), failingScript)).rejects.toThrow(
        /boom/
      )

      const badJsonScript = join(root, 'bad-json.sh')
      writeFileSync(badJsonScript, '#!/bin/sh\nprintf "{not-json\\n"\n')
      chmodSync(badJsonScript, 0o755)
      await expect(rustEvaluateInstallPreflight(preflightBase({}), badJsonScript)).rejects.toThrow(
        /invalid JSON response/
      )
    }
  })

  it('closes download verification into the install preflight ledger and reports explicit failures', async () => {
    const root = tempDir()
    const payload = Buffer.from('tavro-closed-loop-payload')
    const digest = sha512Base64(payload)
    const filePath = join(root, 'Tavro-1.4.273.AppImage')
    writeFileSync(filePath, payload)
    clearDownloadedArtifactVerifications()

    expect(
      await verifyDownloadedUpdateEvent({
        version: '1.4.273',
        downloadedFile: filePath,
        files: [{ url: 'Tavro-1.4.273.AppImage', sha512: digest, size: payload.length }],
        sha512: digest
      })
    ).toEqual({ ok: true })
    expect(
      await evaluateHostInstallPreflight({
        platform: 'darwin',
        installPath: '/Applications/Tavro.app/Contents/MacOS/Tavro',
        version: '1.4.273',
        pathWritable: true,
        readOnlyVolume: false
      })
    ).toMatchObject({ decision: 'proceed', allowed: true })

    const tampered = Buffer.from(payload)
    tampered[0] ^= 0xff
    writeFileSync(filePath, tampered)
    const failed = await verifyDownloadedUpdateEvent({
      version: '1.4.273',
      downloadedFile: filePath,
      files: [{ url: 'Tavro-1.4.273.AppImage', sha512: digest, size: payload.length }]
    })
    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.reason).toBe('digest-mismatch')
      expect(failed.status).toMatchObject({
        state: 'error',
        failurePhase: 'download',
        version: '1.4.273',
        retryable: true
      })
      expect(failed.status.state === 'error' ? failed.status.message : '').toContain(
        'digest-mismatch'
      )
    }
    const blocked = await evaluateHostInstallPreflight({
      platform: 'darwin',
      installPath: '/Applications/Tavro.app/Contents/MacOS/Tavro',
      version: '1.4.273',
      pathWritable: true,
      readOnlyVolume: false
    })
    expect(blocked).toMatchObject({
      decision: 'block',
      reason: 'artifact-not-verified',
      recoveryAction: 'redownload',
      allowed: false
    })
    expect(describeInstallPreflightBlock(blocked)).toContain('integrity verification')

    const unavailable = await verifyDownloadedUpdateEvent(
      {
        version: '1.4.274',
        downloadedFile: filePath,
        files: [{ url: 'Tavro-1.4.273.AppImage', sha512: digest }]
      },
      MISSING_BINARY
    )
    expect(unavailable.ok).toBe(false)
    if (!unavailable.ok) {
      expect(unavailable.reason).toBe('rust-unavailable')
      expect(unavailable.status.state === 'error' ? unavailable.status.message : '').toContain(
        'unavailable'
      )
    }
    expect(
      await evaluateHostInstallPreflight({
        platform: 'darwin',
        installPath: '/Applications/Tavro.app/Contents/MacOS/Tavro',
        version: '1.4.274',
        pathWritable: true,
        readOnlyVolume: false
      })
    ).toMatchObject({ decision: 'block', reason: 'artifact-not-verified' })
  })

  it('evaluates host install preflight through the Rust bridge and resolves Linux AppImage targets', async () => {
    clearDownloadedArtifactVerifications()
    expect(
      resolveHostInstallTargetPath(
        'linux',
        { APPIMAGE: '/home/user/Apps/Tavro.AppImage' },
        '/tmp/.mount_tavro/tavro'
      )
    ).toBe('/home/user/Apps/Tavro.AppImage')
    expect(resolveHostInstallTargetPath('linux', {}, '/tmp/.mount_tavro/tavro')).toBe(
      '/tmp/.mount_tavro/tavro'
    )
    expect(
      resolveHostInstallTargetPath(
        'darwin',
        { APPIMAGE: '/ignored' },
        '/Applications/Tavro.app/Contents/MacOS/Tavro'
      )
    ).toBe('/Applications/Tavro.app/Contents/MacOS/Tavro')

    expect(
      await evaluateHostInstallPreflight({
        platform: 'darwin',
        installPath:
          '/private/var/folders/aa/T/AppTranslocation/UUID/d/Tavro.app/Contents/MacOS/Tavro',
        version: '9.9.9',
        pathWritable: true,
        readOnlyVolume: false
      })
    ).toMatchObject({
      decision: 'block',
      reason: 'app-translocated',
      recoveryAction: 'move-app-to-applications',
      allowed: false
    })
    expect(
      await evaluateHostInstallPreflight({
        platform: 'win32',
        installPath: 'C:\\Program Files\\Tavro\\Tavro.exe',
        version: '9.9.9',
        pathWritable: true,
        readOnlyVolume: false,
        installDirectoryStatus: 'dedicated'
      })
    ).toMatchObject({ decision: 'proceed', allowed: true })
    await expect(
      evaluateHostInstallPreflight(
        {
          platform: 'darwin',
          installPath: '/Applications/Tavro.app/Contents/MacOS/Tavro',
          version: '9.9.9',
          pathWritable: true,
          readOnlyVolume: false
        },
        MISSING_BINARY
      )
    ).rejects.toThrow(UpdaterVerifyRustUnavailableError)

    const unavailable = await evaluateNonMacInstallPreflight('9.9.10', MISSING_BINARY)
    expect(unavailable).toMatchObject({
      state: 'error',
      version: '9.9.10',
      retryAction: 'install'
    })
    expect(unavailable?.state === 'error' ? unavailable.message : '').toContain('unavailable')
  })

  it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)(
    'reads real directory permissions for install path preflight',
    async () => {
      clearDownloadedArtifactVerifications()
      const root = tempDir()
      const installPath = join(root, 'Tavro')
      expect(
        await evaluateHostInstallPreflight({
          platform: 'darwin',
          installPath,
          version: '9.9.11'
        })
      ).toMatchObject({ decision: 'proceed', allowed: true })
      try {
        chmodSync(root, 0o555)
        expect(
          await evaluateHostInstallPreflight({
            platform: 'darwin',
            installPath,
            version: '9.9.11'
          })
        ).toMatchObject({
          decision: 'block',
          reason: 'install-path-not-writable',
          recoveryAction: 'grant-permissions'
        })
      } finally {
        chmodSync(root, 0o700)
      }
    }
  )

  it.runIf(process.platform !== 'win32')(
    'rejects non-zero exit, invalid JSON, and timeouts explicitly',
    async () => {
      const dir = tempDir()
      const payload = {
        op: 'is_in_updater_pending_cache',
        cacheRoot: dir,
        filePath: join(dir, 'artifact')
      }
      const writeExecutable = (name: string, content: string): string => {
        const path = join(dir, name)
        writeFileSync(path, content)
        chmodSync(path, 0o755)
        return path
      }
      const nonzero = writeExecutable('nonzero.sh', '#!/bin/sh\nexit 7\n')
      await expect(invokeUpdaterVerify(payload, nonzero)).rejects.toThrow(
        UpdaterVerifyRustUnavailableError
      )
      await expect(invokeUpdaterVerify(payload, nonzero)).rejects.toThrow(/exited with status 7/)
      const invalid = writeExecutable('invalid.sh', '#!/bin/sh\nprintf "not-json\\n"\n')
      await expect(invokeUpdaterVerify(payload, invalid)).rejects.toThrow(/invalid JSON/)
      const slow = writeExecutable('slow.sh', '#!/bin/sh\nexec sleep 5\n')
      await expect(invokeUpdaterVerify(payload, slow, 50)).rejects.toThrow(/timed out/)
    }
  )
})
