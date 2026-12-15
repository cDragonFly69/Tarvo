import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { afterAll, describe, expect, it } from 'vitest'
import {
  MenuTrayRustUnavailableError,
  resolveMenuTrayRustExecutable,
  rustDetectAcceleratorConflicts,
  rustEvaluateMenuState,
  rustReduceTrayState
} from '../menu/rust-menu-tray-client'
import {
  NotificationPolicyRustUnavailableError,
  rustClassifyWindowsFocusAssist,
  rustComputeDesktopAway,
  rustEvaluateNotificationDelivery,
  rustParseMacosFocusAssertions,
  rustReserveNotificationCooldown
} from './rust-notification-policy-client'
import {
  WindowsMetadataRustUnavailableError,
  rustClassifyDpapiUnprotectResult,
  rustEvaluateCommandLineRecoveryHealth,
  rustInspectDpapiBlobHeader,
  rustParseChromiumLocalStateDpapiKey,
  rustParseWindowsCimProcessRows,
  rustProjectWindowsIdentityRows,
  rustResolveSystem32ExePath
} from '../windows/rust-windows-metadata-client'
import { readChromiumLocalStateDpapiKey } from '../windows-dpapi/chromium-local-state-key'

const MISSING_BINARY = '/nonexistent/tavro-rust-domain10-2-missing-binary'
const tempDirs: string[] = []

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('domain 10.2 desktop system integration (real tavro-rust binary)', () => {
  it('registers all domain 10.1 and 10.2 desktop.* capabilities in release binary', () => {
    const binary = resolveMenuTrayRustExecutable()
    const res = runProcessSync({
      program: binary,
      args: ['capabilities'],
      timeoutMs: 5_000,
      maxOutputBytes: 1024 * 1024
    })
    expect(res.code).toBe(0)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: capabilities emits JSON with implemented string[].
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
        'desktop.dpapi-metadata'
      ])
    )
  })

  it('evaluates menu rules, accelerator conflicts, and bounded tray state', () => {
    const macRules = rustEvaluateMenuState({
      platform: 'darwin',
      appUpdatesEnabled: true,
      publisherServicesEnabled: false,
      hasQuitHandler: true,
      hasQuitAndStopAllSessions: true,
      currentAppearanceDefaultOn: undefined,
      checkForUpdatesModifiers: {
        triggeredByAccelerator: false,
        altKey: true,
        metaKey: true,
        shiftKey: true
      }
    })
    expect(macRules.isMac).toBe(true)
    expect(macRules.quitAccelerator).toBe('CmdOrCtrl+Q')
    expect(macRules.registerUndoRedoAccelerators).toBe(true)
    expect(macRules.nextDefaultOnAppearanceValue).toBe(false)
    expect(macRules.checkForUpdatesAction).toEqual({
      includePrerelease: false,
      includePerfPrerelease: false,
      localBuild: true
    })

    const winRules = rustEvaluateMenuState({
      platform: 'win32',
      appUpdatesEnabled: true,
      publisherServicesEnabled: true,
      hasQuitHandler: true,
      hasQuitAndStopAllSessions: false,
      currentAppearanceDefaultOn: false,
      checkForUpdatesModifiers: {
        triggeredByAccelerator: false,
        ctrlKey: true,
        shiftKey: true
      }
    })
    expect(winRules.isMac).toBe(false)
    expect(winRules.quitAccelerator).toBeUndefined()
    expect(winRules.registerMinimizeAccelerator).toBe(false)
    expect(winRules.nextDefaultOnAppearanceValue).toBe(true)
    expect(winRules.checkForUpdatesAction).toEqual({
      includePrerelease: true,
      includePerfPrerelease: true,
      localBuild: false
    })

    const conflicts = rustDetectAcceleratorConflicts('darwin', [
      { actionId: 'app.settings', accelerator: 'CmdOrCtrl+,' },
      { actionId: 'custom.settings', accelerator: 'Command+,' },
      { actionId: 'app.quitAll', accelerator: 'Option+Cmd+Q' }
    ])
    expect(conflicts.truncated).toBe(false)
    expect(conflicts.conflicts.some((c) => c.kind === 'duplicate-binding')).toBe(true)
    expect(conflicts.conflicts.some((c) => c.kind === 'reserved-os-shortcut')).toBe(true)

    const winCollisions = rustDetectAcceleratorConflicts('win32', [
      { actionId: 'window.minimize', accelerator: 'Ctrl+M' }
    ])
    expect(winCollisions.conflicts.some((c) => c.kind === 'terminal-shortcut-collision')).toBe(true)

    const oversized = Array.from({ length: 300 }, (_, i) => ({
      actionId: `action.${i}`,
      accelerator: `Ctrl+Shift+F${i}`
    }))
    const bounded = rustDetectAcceleratorConflicts('linux', oversized)
    expect(bounded.truncated).toBe(true)
    expect(bounded.evaluatedCount).toBe(256)

    const tray = rustReduceTrayState({
      platform: 'darwin',
      isDevInstance: true,
      devInstanceLabel: 'rust-102',
      publisherServicesEnabled: true,
      hasQuitAndStopAllSessions: true,
      needsYouCount: 2,
      waitingInputCount: 3,
      unreadCount: 50_000,
      activityWaitingSuffix: 'activity waiting'
    })
    expect(tray.traySupported).toBe(true)
    expect(tray.priority).toBe('needs_you')
    expect(tray.attentionActive).toBe(true)
    expect(tray.badgeCount).toBe(9999)
    expect(tray.badgeLabel).toBe('99+')
    expect(tray.tooltip).toBe('Tavro DEV (rust-102) - activity waiting')

    const linuxTray = rustReduceTrayState({ platform: 'linux', isDevInstance: false })
    expect(linuxTray.traySupported).toBe(false)
    expect(linuxTray.priority).toBe('idle')
  })

  it('enforces notification suppression, bounded cooldown, and BUG-004/017 needs_you fast-path', () => {
    const baseSettings = {
      enabled: true,
      agentTaskComplete: true,
      agentNeedsInput: true,
      terminalBell: true,
      suppressWhenFocused: true,
      mutedNotificationSourceIds: [] as string[],
      quietHours: {
        enabled: true,
        startMinutes: 22 * 60,
        endMinutes: 8 * 60,
        nowMinutes: 23 * 60 + 30
      },
      respectOsFocusMode: true
    }

    const suppressed = rustEvaluateNotificationDelivery({
      source: 'agent-task-complete',
      agentState: 'finished',
      worktreeId: 'wt-1',
      windowVisible: false,
      windowFocused: false,
      osFocusActive: false,
      notificationSupported: true,
      nowMs: 10_000,
      settings: baseSettings
    })
    expect(suppressed.shouldDeliverDesktop).toBe(false)
    expect(suppressed.suppressReason).toBe('suppressed-quiet-hours')
    expect(suppressed.shouldSetTrayAttention).toBe(true)
    expect(suppressed.urgentNeedsYou).toBe(false)

    const urgent = rustEvaluateNotificationDelivery({
      source: 'agent-task-complete',
      agentState: 'needs_you',
      priority: 'needs_you',
      worktreeId: 'wt-1',
      isActiveWorktree: true,
      windowVisible: true,
      windowFocused: true,
      osFocusActive: true,
      hasMobileDispatcher: true,
      notificationSupported: true,
      nowMs: 10_200,
      settings: baseSettings,
      recentDesktopCooldowns: [{ key: suppressed.desktopDedupeKey, timestampMs: 10_000 }]
    })
    expect(urgent.shouldDeliverDesktop).toBe(true)
    expect(urgent.suppressReason).toBeUndefined()
    expect(urgent.urgentNeedsYou).toBe(true)
    expect(urgent.bypassCooldown).toBe(true)
    expect(urgent.bypassQuietHours).toBe(true)
    expect(urgent.bypassReadInterval).toBe(true)
    expect(urgent.flushImmediately).toBe(true)
    expect(urgent.shouldDispatchMobile).toBe(true)

    // Bounded cooldown retention (cap <= 50)
    const manyEntries = Array.from({ length: 65 }, (_, i) => ({
      key: `k-${i}`,
      timestampMs: 20_000 + i
    }))
    const cooldownRes = rustReserveNotificationCooldown(manyEntries, 'k-new', 20_100)
    expect(cooldownRes.allowed).toBe(true)
    expect(cooldownRes.updatedCooldowns.length).toBeLessThanOrEqual(50)

    expect(
      rustParseMacosFocusAssertions(
        JSON.stringify({ data: [{ storeAssertionRecords: [{ id: 1 }] }] })
      )
    ).toBe(true)
    expect(rustParseMacosFocusAssertions('malformed')).toBe(false)
    expect(rustClassifyWindowsFocusAssist(0)).toBe(false)
    expect(rustClassifyWindowsFocusAssist(1)).toBe(true)
    expect(rustClassifyWindowsFocusAssist(2)).toBe(true)
    expect(rustComputeDesktopAway('locked', 0, 300)).toBe(true)
    expect(rustComputeDesktopAway('active', 100, 300)).toBe(false)
  })

  it('parses Windows CIM rows, cmdline health, System32 paths, and DPAPI metadata', async () => {
    const cimRows = rustParseWindowsCimProcessRows(
      JSON.stringify([
        { ProcessId: 10, ParentProcessId: 1, Name: 'node.exe', CommandLine: 'node index.js' },
        { ProcessId: '20', ParentProcessId: '10', Name: 'cmd.exe', CommandLine: null }
      ])
    )
    expect(cimRows).toEqual([
      { pid: 10, ppid: 1, name: 'node.exe', command: 'node index.js' },
      { pid: 20, ppid: 10, name: 'cmd.exe', command: 'cmd.exe' }
    ])
    expect(rustParseWindowsCimProcessRows('{broken')).toBeNull()

    const identity = rustProjectWindowsIdentityRows(cimRows ?? [])
    expect(identity).toEqual([
      { pid: 10, ppid: 1, name: 'node.exe' },
      { pid: 20, ppid: 10, name: 'cmd.exe' }
    ])

    const refused = rustEvaluateCommandLineRecoveryHealth(10, [
      { pid: 10, commandLine: '' },
      { pid: 20, commandLine: 'cmd.exe' }
    ])
    expect(refused.status).toBe('refused')
    expect(refused.shouldWarn).toBe(true)
    expect(refused.withCommandLine).toBe(1)

    expect(rustResolveSystem32ExePath('reg.exe', 'D:\\Win', 'E:\\Win')).toBe(
      'D:\\Win\\System32\\reg.exe'
    )
    expect(rustResolveSystem32ExePath('reg.exe', 'relative', '')).toBe(
      'C:\\Windows\\System32\\reg.exe'
    )

    // Construct a DPAPI-prefixed standard DATA_BLOB header (dwVersion=1, standard provider GUID, dwMasterKeyVersion=2)
    const providerGuid = Buffer.from([
      0xd0, 0x8c, 0x9d, 0xdf, 0x01, 0x15, 0xd1, 0x11, 0x8c, 0x7a, 0x00, 0xc0, 0x4f, 0xc2, 0x97, 0xeb
    ])
    const versionBuf = Buffer.alloc(4)
    versionBuf.writeUInt32LE(1, 0)
    const masterKeyVerBuf = Buffer.alloc(4)
    masterKeyVerBuf.writeUInt32LE(2, 0)
    const fullBlob = Buffer.concat([
      Buffer.from('DPAPI', 'utf8'),
      versionBuf,
      providerGuid,
      masterKeyVerBuf,
      Buffer.alloc(16, 0xab)
    ])
    const blobBase64 = fullBlob.toString('base64')

    const inspected = rustInspectDpapiBlobHeader(blobBase64)
    expect(inspected.valid).toBe(true)
    expect(inspected.keyScheme).toBe('dpapi_prefixed')
    expect(inspected.hasStandardProviderGuid).toBe(true)
    expect(inspected.envelopeVersion).toBe(1)
    expect(inspected.masterKeyVersion).toBe(2)

    const localStateJson = JSON.stringify({ os_crypt: { encrypted_key: blobBase64 } })
    const parsedKey = rustParseChromiumLocalStateDpapiKey(localStateJson)
    expect(parsedKey.status).toBe('ok')
    expect(parsedKey.keyScheme).toBe('dpapi')
    expect(parsedKey.wrappedKey).toBe(fullBlob.subarray(5).toString('base64'))

    const dir = mkdtempSync(join(tmpdir(), 'tavro-dpapi-test-'))
    tempDirs.push(dir)
    const localStateFile = join(dir, 'Local State')
    writeFileSync(localStateFile, localStateJson, 'utf8')
    const fileResult = await readChromiumLocalStateDpapiKey(localStateFile)
    expect(fileResult).toEqual({
      status: 'ok',
      wrappedKey: fullBlob.subarray(5).toString('base64')
    })

    const rejected = rustClassifyDpapiUnprotectResult({
      exitCode: 1,
      timedOut: false,
      stderr: 'CryptographicException: Key not valid for use in specified state.',
      stdout: ''
    })
    expect(rejected.status).toBe('rejected')
    expect(rejected.errorKind).toBe('dpapi_key_rejected')

    const timeout = rustClassifyDpapiUnprotectResult({
      exitCode: null,
      timedOut: true,
      stderr: '',
      stdout: ''
    })
    expect(timeout.status).toBe('error')
    expect(timeout.retryable).toBe(true)
    expect(timeout.errorKind).toBe('timeout')
  })

  it('throws explicit unavailable errors when tavro-rust binary is missing (zero silent fallback)', () => {
    expect(() =>
      rustEvaluateMenuState(
        {
          platform: 'darwin',
          appUpdatesEnabled: true,
          publisherServicesEnabled: true,
          hasQuitHandler: true,
          hasQuitAndStopAllSessions: true
        },
        MISSING_BINARY
      )
    ).toThrow(MenuTrayRustUnavailableError)

    expect(() =>
      rustEvaluateNotificationDelivery(
        {
          source: 'agent-task-complete',
          nowMs: 1_000,
          settings: {
            enabled: true,
            agentTaskComplete: true,
            agentNeedsInput: true,
            terminalBell: true,
            suppressWhenFocused: false,
            mutedNotificationSourceIds: []
          }
        },
        MISSING_BINARY
      )
    ).toThrow(NotificationPolicyRustUnavailableError)

    expect(() =>
      rustResolveSystem32ExePath('cmd.exe', undefined, undefined, MISSING_BINARY)
    ).toThrow(WindowsMetadataRustUnavailableError)
  })
})
