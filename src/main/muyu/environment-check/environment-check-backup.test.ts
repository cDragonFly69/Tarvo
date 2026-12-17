import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentCheckReport,
  MuyuLocalEnvironment
} from '../../../shared/muyu/environment-check/environment-check-types'
import { applyEnvironmentFixes } from './environment-check-fix'
import {
  backupStorePath,
  listBackupSummaries,
  restoreEnvironmentBackups,
  validateBackupTarget
} from './environment-check-backup'
import type { MuyuProcessResult } from './run-process'

type ProcessCall = { program: string; args: string[] }
type Runner = (input: {
  program: string
  args: string[]
  timeoutMs?: number
}) => Promise<MuyuProcessResult>

const ok = (stdout = ''): MuyuProcessResult => ({ code: 0, stdout, stderr: '' })
const fail = (stderr = ''): MuyuProcessResult => ({ code: 1, stdout: '', stderr })

function makeReport(
  options: {
    platform?: string
    local?: Partial<MuyuLocalEnvironment>
    items?: Partial<Record<MuyuEnvironmentCheckItem['id'], Partial<MuyuEnvironmentCheckItem>>>
  } = {}
): MuyuEnvironmentCheckReport {
  const platform = options.platform ?? 'darwin'
  const local: MuyuLocalEnvironment = {
    platform,
    locationServicesState: 'enabled',
    timezone: 'Asia/Shanghai',
    rawTimezoneName: 'Asia/Shanghai',
    utcOffsetMinutes: -480,
    regionCode: 'CN',
    geolocationCountryCode: null,
    geolocationCoordinates: null,
    systemLanguage: 'zh-Hans-CN',
    systemLocale: 'zh_CN',
    ...options.local
  }
  const ids: MuyuEnvironmentCheckItem['id'][] = [
    'proxy-ip',
    'ip-stability',
    'dns-leak',
    'location-services',
    'timezone',
    'location-match',
    'system-language',
    'ai-connectivity'
  ]
  const defaults: Record<string, Partial<MuyuEnvironmentCheckItem>> = {
    timezone: {
      status: 'warn',
      reason: 'mismatch',
      fixKind: 'auto',
      settingsPane: 'timezone'
    },
    'location-match': {
      status: 'warn',
      reason: 'mismatch',
      fixKind: 'auto',
      settingsPane: 'region'
    },
    'system-language': {
      status: 'warn',
      reason: 'mismatch',
      fixKind: 'auto',
      settingsPane: 'language'
    }
  }
  const items: MuyuEnvironmentCheckItem[] = ids.map((id) => ({
    id,
    status: 'pass',
    mainlandChina: false,
    reason: 'ok',
    fixKind: null,
    settingsPane: null,
    ...defaults[id],
    ...options.items?.[id]
  }))
  return {
    checkedAt: 1,
    route: { kind: 'proxy-setting', proxyUrl: 'http://127.0.0.1:7890', takeover: true },
    proxyIp: {
      ip: '203.0.113.10',
      countryCode: 'US',
      countryName: 'United States',
      region: 'California',
      city: 'Los Angeles',
      timezone: 'America/Los_Angeles',
      utcOffsetMinutes: -480,
      languages: ['en-US'],
      isp: 'Example',
      hostingKind: 'isp',
      coordinates: null
    },
    local,
    aiConnectivity: null,
    items,
    hasMainlandChinaWarning: false,
    hasAnyWarning: true,
    allPassed: false,
    hasAutoFixableItems: true
  }
}

function recordingRunner(
  handler: (call: ProcessCall) => MuyuProcessResult | Promise<MuyuProcessResult>
): { calls: ProcessCall[]; run: Runner } {
  const calls: ProcessCall[] = []
  return {
    calls,
    run: async (input) => {
      const call = { program: input.program, args: input.args }
      calls.push(call)
      return handler(call)
    }
  }
}

function macReadHandler(values: {
  appleLocale?: MuyuProcessResult
  country?: MuyuProcessResult
  languages?: MuyuProcessResult
  timezone?: MuyuProcessResult
}): (call: ProcessCall) => MuyuProcessResult {
  return (call) => {
    if (call.program === '/usr/bin/defaults' && call.args[0] === 'read') {
      if (call.args[2] === 'AppleLocale') {
        return values.appleLocale ?? ok('zh_CN\n')
      }
      if (call.args[2] === 'Country') {
        return values.country ?? ok('CN\n')
      }
      if (call.args[2] === 'AppleLanguages') {
        return values.languages ?? ok('(\n    "zh-Hans-CN",\n    "en-US"\n)\n')
      }
    }
    if (call.program === 'readlink' && call.args[0] === '/etc/localtime') {
      return values.timezone ?? ok('/var/db/timezone/zoneinfo/Asia/Shanghai\n')
    }
    return ok()
  }
}

async function readSnapshot(backupRoot: string): Promise<{
  version: number
  entries: {
    itemId: string
    backedUpAt: number
    summary: string
    targets: { kind: string; path: string; existed: boolean; value: unknown }[]
  }[]
}> {
  return JSON.parse(await readFile(backupStorePath(backupRoot), 'utf8'))
}

describe('environment check fix backup and restore', () => {
  let backupRoot = ''

  beforeEach(async () => {
    backupRoot = await mkdtemp(join(tmpdir(), 'tavro-env-backup-'))
  })

  afterEach(async () => {
    await rm(backupRoot, { recursive: true, force: true })
  })

  it('persists original values before fixes, keeps first snapshot on repeat fixes, and restores them', async () => {
    const report = makeReport()
    const first = recordingRunner(macReadHandler({}))
    const env: Record<string, string | undefined> = {}
    await applyEnvironmentFixes(report, {
      platform: 'darwin',
      run: first.run,
      backupRoot,
      now: () => 1_700_000_000_000,
      env
    })
    const firstWriteIndex = first.calls.findIndex((call) => call.program === '/usr/bin/osascript')
    const readIndexes = first.calls
      .map((call, index) =>
        call.program === '/usr/bin/defaults' && call.args[0] === 'read' ? index : -1
      )
      .filter((index) => index >= 0)
    expect(readIndexes.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(...readIndexes)).toBeLessThan(firstWriteIndex)
    expect(env.TZ).toBe('America/Los_Angeles')

    const snapshot = await readSnapshot(backupRoot)
    expect(snapshot.version).toBe(1)
    expect(snapshot.entries.map((entry) => entry.itemId)).toEqual([
      'timezone',
      'location-match',
      'system-language'
    ])
    expect(snapshot.entries[0].backedUpAt).toBe(1_700_000_000_000)
    expect(snapshot.entries[0].targets[0]).toMatchObject({
      kind: 'macos-timezone',
      path: '/etc/localtime',
      existed: true,
      value: 'Asia/Shanghai'
    })
    expect(snapshot.entries[1].targets).toEqual([
      expect.objectContaining({
        path: 'NSGlobalDomain.AppleLocale',
        value: 'zh_CN',
        existed: true
      }),
      expect.objectContaining({ path: 'NSGlobalDomain.Country', value: 'CN', existed: true })
    ])
    expect(snapshot.entries[2].targets[0]).toMatchObject({
      path: 'NSGlobalDomain.AppleLanguages',
      value: ['zh-Hans-CN', 'en-US'],
      existed: true
    })

    const mode = (await stat(backupStorePath(backupRoot))).mode & 0o777
    expect(mode).toBe(0o600)
    expect((await readdir(backupRoot)).filter((name) => name.endsWith('.tmp'))).toEqual([])

    const second = recordingRunner(
      macReadHandler({
        appleLocale: ok('en_US\n'),
        country: ok('US\n'),
        languages: ok('(\n    "en-US"\n)\n'),
        timezone: ok('/var/db/timezone/zoneinfo/America/Los_Angeles\n')
      })
    )
    await applyEnvironmentFixes(report, {
      platform: 'darwin',
      run: second.run,
      backupRoot,
      now: () => 1_800_000_000_000,
      env
    })
    expect(
      second.calls.filter(
        (call) =>
          (call.program === '/usr/bin/defaults' && call.args[0] === 'read') ||
          call.program === 'readlink'
      )
    ).toEqual([])
    const afterSecond = await readSnapshot(backupRoot)
    expect(afterSecond.entries[0].backedUpAt).toBe(1_700_000_000_000)
    expect(afterSecond.entries[1].targets[0]).toMatchObject({ value: 'zh_CN' })
    expect(afterSecond.entries[2].targets[0]).toMatchObject({ value: ['zh-Hans-CN', 'en-US'] })

    const summaries = await listBackupSummaries({ backupRoot })
    expect(summaries).toHaveLength(3)
    expect(summaries[0]).toMatchObject({ itemId: 'timezone', backedUpAt: 1_700_000_000_000 })

    const restore = recordingRunner(macReadHandler({}))
    const restored = await restoreEnvironmentBackups('timezone', {
      platform: 'darwin',
      run: restore.run,
      backupRoot,
      env
    })
    expect(restored.restoredItems).toEqual(['timezone'])
    expect(restored.failures).toEqual([])
    expect(restore.calls).toEqual([
      expect.objectContaining({
        program: '/usr/bin/osascript',
        args: ['-e', expect.stringContaining('Asia/Shanghai')]
      })
    ])
    expect(env.TZ).toBe('Asia/Shanghai')
    expect((await readSnapshot(backupRoot)).entries.map((entry) => entry.itemId)).toEqual([
      'location-match',
      'system-language'
    ])

    const allRestore = recordingRunner(macReadHandler({}))
    const rest = await restoreEnvironmentBackups(undefined, {
      platform: 'darwin',
      run: allRestore.run,
      backupRoot,
      env
    })
    expect(rest.restoredItems).toEqual(['location-match', 'system-language'])
    expect(rest.failures).toEqual([])
    expect(rest.backups).toEqual([])
    expect(rest.requiresLogoutOrRestart).toBe(true)
    const writeCalls = allRestore.calls.filter((call) => call.args[0] === 'write')
    expect(writeCalls).toEqual([
      {
        program: '/usr/bin/defaults',
        args: ['write', 'NSGlobalDomain', 'AppleLocale', '-string', 'zh_CN']
      },
      {
        program: '/usr/bin/defaults',
        args: ['write', 'NSGlobalDomain', 'Country', '-string', 'CN']
      },
      {
        program: '/usr/bin/defaults',
        args: ['write', 'NSGlobalDomain', 'AppleLanguages', '-array', 'zh-Hans-CN', 'en-US']
      }
    ])
  })

  it('removes settings that did not exist before the fix', async () => {
    const report = makeReport({
      items: {
        timezone: { status: 'pass', reason: 'ok', fixKind: null, settingsPane: null },
        'system-language': { status: 'pass', reason: 'ok', fixKind: null, settingsPane: null }
      }
    })
    const fixRunner = recordingRunner(
      macReadHandler({
        appleLocale: fail(
          'The domain/default pair of (kCFPreferencesAnyApplication, AppleLocale) does not exist'
        )
      })
    )
    await applyEnvironmentFixes(report, {
      platform: 'darwin',
      run: fixRunner.run,
      backupRoot,
      now: () => 42,
      env: {}
    })
    const snapshot = await readSnapshot(backupRoot)
    expect(snapshot.entries).toHaveLength(1)
    expect(snapshot.entries[0].itemId).toBe('location-match')
    expect(snapshot.entries[0].targets).toEqual([
      expect.objectContaining({
        path: 'NSGlobalDomain.AppleLocale',
        existed: false,
        value: null
      }),
      expect.objectContaining({
        path: 'NSGlobalDomain.Country',
        existed: true,
        value: 'CN'
      })
    ])

    const restore = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups('location-match', {
      platform: 'darwin',
      run: restore.run,
      backupRoot,
      env: {}
    })
    expect(result.failures).toEqual([])
    expect(result.restoredItems).toEqual(['location-match'])
    expect(restore.calls).toEqual([
      {
        program: '/usr/bin/defaults',
        args: ['delete', 'NSGlobalDomain', 'AppleLocale']
      },
      {
        program: '/usr/bin/defaults',
        args: ['write', 'NSGlobalDomain', 'Country', '-string', 'CN']
      }
    ])
  })

  it('keeps the backup when restore fails so the user can retry', async () => {
    const report = makeReport({
      items: {
        'location-match': { status: 'pass', reason: 'ok', fixKind: null, settingsPane: null },
        'system-language': { status: 'pass', reason: 'ok', fixKind: null, settingsPane: null }
      }
    })
    await applyEnvironmentFixes(report, {
      platform: 'darwin',
      run: recordingRunner(macReadHandler({})).run,
      backupRoot,
      now: () => 99,
      env: {}
    })
    const failing = recordingRunner(() => fail('permission denied'))
    const failed = await restoreEnvironmentBackups('timezone', {
      platform: 'darwin',
      run: failing.run,
      backupRoot,
      env: {}
    })
    expect(failed.restoredItems).toEqual([])
    expect(failed.failures).toHaveLength(1)
    expect(failed.failures[0]).toMatchObject({ itemId: 'timezone' })
    expect(failed.failures[0].message).toContain('permission denied')
    expect(failed.backups).toEqual([
      expect.objectContaining({ itemId: 'timezone', backedUpAt: 99 })
    ])
    expect((await readSnapshot(backupRoot)).entries.map((entry) => entry.itemId)).toEqual([
      'timezone'
    ])

    const retry = recordingRunner(() => ok())
    const restored = await restoreEnvironmentBackups('timezone', {
      platform: 'darwin',
      run: retry.run,
      backupRoot,
      env: {}
    })
    expect(restored.restoredItems).toEqual(['timezone'])
    expect(restored.failures).toEqual([])
    expect(restored.backups).toEqual([])
    expect(await listBackupSummaries({ backupRoot })).toEqual([])
  })

  it('rejects path traversal and non-allowlisted backup targets without touching settings', async () => {
    const tampered = {
      version: 1,
      entries: [
        {
          itemId: 'timezone',
          backedUpAt: 7,
          summary: 'tampered',
          targets: [
            {
              kind: 'macos-default',
              path: 'NSGlobalDomain.AppleLocale/../../Library/Preferences/evil',
              existed: true,
              value: 'en_US',
              summary: 'evil'
            }
          ]
        }
      ]
    }
    await writeFile(backupStorePath(backupRoot), JSON.stringify(tampered), { mode: 0o600 })
    const runner = recordingRunner(() => ok())
    const result = await restoreEnvironmentBackups('timezone', {
      platform: 'darwin',
      run: runner.run,
      backupRoot,
      env: {}
    })
    expect(runner.calls).toEqual([])
    expect(result.restoredItems).toEqual([])
    expect(result.failures).toHaveLength(1)
    expect(result.failures[0].message).toMatch(/Unsafe backup target path|not allowed/)
    expect((await readSnapshot(backupRoot)).entries).toHaveLength(1)

    expect(() =>
      validateBackupTarget({
        kind: 'macos-timezone',
        path: '/etc/passwd',
        existed: true,
        value: 'Asia/Shanghai',
        summary: 'x'
      } as never)
    ).toThrow(/not allowed/)
    expect(() =>
      validateBackupTarget({
        kind: 'macos-timezone',
        path: '/etc/localtime',
        existed: true,
        value: 'Asia/Shanghai; rm -rf /',
        summary: 'x'
      } as never)
    ).toThrow(/Invalid time zone/)
  })

  it('does not change system settings when the backup cannot be captured', async () => {
    const report = makeReport({
      local: { timezone: null, rawTimezoneName: null },
      items: {
        'location-match': { status: 'pass', reason: 'ok', fixKind: null, settingsPane: null },
        'system-language': { status: 'pass', reason: 'ok', fixKind: null, settingsPane: null }
      }
    })
    const runner = recordingRunner((call) => {
      if (call.program === 'readlink' || call.program === '/usr/sbin/systemsetup') {
        return fail('unavailable')
      }
      return ok()
    })
    await expect(
      applyEnvironmentFixes(report, {
        platform: 'darwin',
        run: runner.run,
        backupRoot,
        env: {}
      })
    ).rejects.toThrow(/time zone/i)
    expect(runner.calls.some((call) => call.program === '/usr/bin/osascript')).toBe(false)
    await expect(stat(backupStorePath(backupRoot))).rejects.toThrow()
  })
})
